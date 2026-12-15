// CryptoPnlAnalysis.tsx
// ─────────────────────
// Crypto → PnL Analysis. Same sections/metrics as the "truePnL" flat.php report
// (/var/www/html/true/flat.php), but fed live from the Delta Exchange wallet ledger
// (GET /crypto/pnl-history on algo-2_0 :8010) instead of a hardcoded JSON blob:
//   • FY target progress, with and without month-to-month carry forward
//   • Capital / Realised / Charges / Net / PnL-to-DD cards + Statistics grid
//   • Year heatmap, month calendar (labelled PnL / charges / net / DD), equity / drawdown / PnL-vs-DD
//     lines with Day/Week/Month grouping, weekday pie, weekday + monthly tables
// Backend returns USD per day; INR uses Delta's fixed peg (usd_inr_rate).
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import Chart from "react-apexcharts";
import type { ApexOptions } from "apexcharts";
import PageMeta from "../../components/common/PageMeta";
import { useTheme } from "../../context/ThemeContext";
import { useAuth } from "../../context/AuthContext";
import { authFetch } from "../../utils/authGuard";
import DateInput from "../../components/ui/DateInput";
import DailyReportPanel from "../../components/crypto/DailyReportPanel";
import LoadingCard from "../../components/crypto/LoadingCard";
import DailyReportTable, { type DailyReportRow } from "../../components/scanner/DailyReportTable";

const ALGO2_API_BASE = (
  (import.meta.env.VITE_ALGO2_API_BASE_URL as string) || "http://localhost:8010"
).replace(/\/+$/, "");
const PNL_HISTORY_URL = `${ALGO2_API_BASE}/crypto/pnl-history`;
const PNL_ACCOUNTS_URL = `${ALGO2_API_BASE}/crypto/pnl-accounts`;
type PnlAccount = { id: string; name: string; ready: boolean };

type ApiDay = { date: string; pnl: number; charges: number; brokerage?: number; gst?: number; net: number; trades: number; symbols: number };
type ApiResponse = {
  status: string;
  usd_inr_rate: number;
  daily: ApiDay[];
  first_date: string;
  last_date: string;
  tz: "utc" | "ist";
  detail?: string;
  wallet?: { balance_usd: number; available_usd: number } | null;
  sync?: { syncing?: boolean; error: string | null; last_sync_at: string | null; last_full_sync_at: string | null; last_sync_mode: string | null; wallet_rows: number; order_rows: number };
  capital?: {
    flows: { date: string; time: string; type: "deposit" | "withdrawal"; amount: number }[];
    deposits: number;
    withdrawals: number;
    net_invested: number;
  };
};
type Entry = { date: string; value: number; charges: number; brokerage: number; gst: number };
type Currency = "INR" | "USD";
type Grouping = "day" | "week" | "month";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const WEEKDAY_FULL = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const GREEN = "#42a53f";
const RED = "#fe595c";

const LS = {
  capital: "cryptoPnl.capitalInr", // per account: `${LS.capital}.${accountId}`
  account: "cryptoPnl.accountId",
  target: "cryptoPnl.targetPct",
  currency: "cryptoPnl.currency",
  tz: "cryptoPnl.tz",
};

// ── date helpers (all dates are "YYYY-MM-DD" strings; parsed as local dates so
//    no timezone shift ever moves a bucket to the neighbouring day) ──────────
function parseDate(iso: string): Date {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
}
function toIso(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function addDays(d: Date, n: number): Date {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
}
function fyStartYear(d: Date): number {
  return d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1;
}
function weekStartIso(iso: string): string {
  const d = parseDate(iso);
  const dow = (d.getDay() + 6) % 7; // Monday = 0
  return toIso(addDays(d, -dow));
}

// ── period filters (flat.php's nav: Max, Prev. Month, 60D, 90D, Curr. FY, ...) ─
type PeriodKey = string;
function periodRange(key: PeriodKey, today: Date): [string, string] | null {
  const t = toIso(today);
  const lastN = (n: number): [string, string] => [toIso(addDays(today, -(n - 1))), t];
  switch (key) {
    case "All": return null;
    case "Last7Days": return lastN(7);
    case "Last30Days": return lastN(30);
    case "Last60Days": return lastN(60);
    case "Last90Days": return lastN(90);
    case "Last180Days": return lastN(180);
    case "Last360Days": return lastN(360);
    case "Last365Days": return lastN(365);
    case "CurrentWeek": return [weekStartIso(t), t];
    case "CurrentMonth": return [toIso(new Date(today.getFullYear(), today.getMonth(), 1)), t];
    case "PreviousMonth": {
      const s = new Date(today.getFullYear(), today.getMonth() - 1, 1);
      return [toIso(s), toIso(new Date(today.getFullYear(), today.getMonth(), 0))];
    }
    case "CurrentFY": return [`${fyStartYear(today)}-04-01`, t];
    case "PreviousFY": {
      const y = fyStartYear(today) - 1;
      return [`${y}-04-01`, `${y + 1}-03-31`];
    }
    default: {
      const m = /^FY(\d{4})$/.exec(key);
      if (m) {
        const y = Number(m[1]);
        return [`${y}-04-01`, `${y + 1}-03-31`];
      }
      return null;
    }
  }
}
const PERIOD_LABELS: Record<string, string> = {
  All: "Max", PreviousMonth: "Prev. Month", Last60Days: "60D", Last90Days: "90D", CurrentFY: "Curr. FY",
  PreviousFY: "Prev. FY", Last7Days: "7D", Last30Days: "30D", Last180Days: "180D", Last360Days: "360D",
  CurrentWeek: "Curr. Week", CurrentMonth: "Curr. Month", Last365Days: "365D",
};
function periodLabel(key: string): string {
  const m = /^FY(\d{4})$/.exec(key);
  if (m) return `FY ${m[1]}-${String(Number(m[1]) + 1).slice(2)}`;
  return PERIOD_LABELS[key] || key;
}

// ── number formatting ───────────────────────────────────────────────────────
function makeFormatters(currency: Currency) {
  const sym = currency === "INR" ? "₹" : "$";
  const locale = currency === "INR" ? "en-IN" : "en-US";
  const money = (v: number, digits = 2) =>
    `${v < 0 ? "-" : ""}${sym}${Math.abs(v).toLocaleString(locale, { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
  // flat.php's formatPnL: L / K short form (USD has no lakh, so K / M there)
  const short = (v: number) => {
    const a = Math.abs(v);
    if (currency === "INR") {
      if (a >= 100000) return `${(v / 100000).toFixed(2)}L`;
      if (a >= 1000) return `${(v / 1000).toFixed(2)}K`;
      return v.toFixed(2);
    }
    if (a >= 1_000_000) return `${(v / 1_000_000).toFixed(2)}M`;
    if (a >= 1000) return `${(v / 1000).toFixed(2)}K`;
    return v.toFixed(2);
  };
  return { sym, money, short };
}
const pnlColor = (v: number) => (v >= 0 ? GREEN : RED);

// ── metric computations (same rules as flat.php) ────────────────────────────
function computeStats(entries: Entry[]) {
  let winCount = 0, loseCount = 0, winSum = 0, loseSum = 0;
  let maxProfit = -Infinity, maxLoss = Infinity, maxProfitDate = "", maxLossDate = "";
  let longestWin = 0, longestLose = 0, streak = 0;
  let inWin: boolean | null = null;
  let cum = 0, peak = 0, maxDD = 0, flatCount = 0;
  for (const e of entries) {
    const v = e.value;
    if (v > maxProfit) { maxProfit = v; maxProfitDate = e.date; }
    if (v < maxLoss) { maxLoss = v; maxLossDate = e.date; }
    if (v > 0) {
      winCount++; winSum += v;
      streak = inWin === true || inWin === null ? streak + 1 : 1;
      inWin = true; longestWin = Math.max(longestWin, streak);
    } else if (v < 0) {
      loseCount++; loseSum += v;
      streak = inWin === false || inWin === null ? streak + 1 : 1;
      inWin = false; longestLose = Math.max(longestLose, streak);
    } else {
      streak = 0; inWin = null; flatCount++;
    }
    cum += v;
    if (cum > peak) peak = cum;
    maxDD = Math.max(maxDD, peak - cum);
  }
  const total = entries.reduce((s, e) => s + e.value, 0);
  const days = entries.length;
  return {
    total, days, winCount, loseCount, longestWin, longestLose, flatCount,
    grossProfit: winSum, grossLoss: loseSum,
    profitFactor: loseSum < 0 ? winSum / -loseSum : Infinity,
    payoff: loseCount && winCount && loseSum < 0 ? (winSum / winCount) / (-loseSum / loseCount) : Infinity,
    maxProfit: days ? maxProfit : 0, maxLoss: days ? maxLoss : 0, maxProfitDate, maxLossDate,
    avgWin: winCount ? winSum / winCount : 0,
    avgLoss: loseCount ? loseSum / loseCount : 0,
    avgDaily: days ? total / days : 0,
    winRate: days ? (winCount / days) * 100 : 0,
    maxDD,
    pnlToDd: maxDD > 0 ? total / maxDD : Infinity,
  };
}

function groupEntries(entries: Entry[], grouping: Grouping): { label: string; value: number }[] {
  if (grouping === "day") return entries.map((e) => ({ label: e.date, value: e.value }));
  const map = new Map<string, number>();
  for (const e of entries) {
    const key = grouping === "week" ? weekStartIso(e.date) : e.date.slice(0, 7);
    map.set(key, (map.get(key) || 0) + e.value);
  }
  return [...map.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([label, value]) => ({ label, value }));
}
function equitySeries(entries: Entry[], grouping: Grouping) {
  let cum = 0, peak = 0;
  return groupEntries(entries, grouping).map(({ label, value }) => {
    cum += value;
    if (cum > peak) peak = cum;
    return { label, cum, dd: cum - peak };
  });
}
function prettyLabel(label: string, grouping: Grouping): string {
  if (grouping === "month") {
    const [y, m] = label.split("-");
    return `${MONTHS[Number(m) - 1]} ${y}`;
  }
  const d = parseDate(label);
  return `${String(d.getDate()).padStart(2, "0")}-${MONTHS[d.getMonth()]}${grouping === "week" ? " wk" : ""}`;
}

// ── small presentational pieces (Falcon-style cards as in flat.php) ─────────
// `corner` picked the old theme's corner art; still accepted, no longer drawn
function Panel({ title, actions, children, className = "" }: { title: string; actions?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <div className={`nx-rise rounded-2xl border border-border bg-card shadow-theme-xs ${className}`}>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-5 py-3.5">
        <h6 className="nx-panel-title font-heading text-[15px] font-bold text-heading">{title}</h6>
        {actions}
      </div>
      <div className="p-4">{children}</div>
    </div>
  );
}

function GroupingButtons({ value, onChange }: { value: Grouping; onChange: (g: Grouping) => void }) {
  return (
    <div className="flex gap-2">
      {(["day", "week", "month"] as Grouping[]).map((g) => (
        <button
          key={g}
          type="button"
          onClick={() => onChange(g)}
          className={`rounded-full border px-3 py-1 text-[12px] font-semibold transition-colors ${
            value === g ? "border-primary bg-primary text-white" : "border-border bg-card text-body hover:border-primary hover:text-primary"
          }`}
        >
          {g[0].toUpperCase() + g.slice(1)}
        </button>
      ))}
    </div>
  );
}

function SectionBanner({ children }: { children: React.ReactNode }) {
  return <div className="nx-section-head"><span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" className="h-[18px] w-[18px]"><path d="M3 17l6-6 4 4 8-8" /><path d="M14 7h7v7" /></svg></span><div><div className="font-heading text-[17px] font-bold text-heading">{children}</div><div className="text-[12px] text-muted">Each month on its own — target vs achieved, net of charges</div></div></div>;
}

function ProgressBar({ percent, label, negative }: { percent: number; label: string; negative?: boolean }) {
  return (
    <div className="relative mb-3 h-[26px] overflow-hidden rounded-full bg-surface-alt">
      <div
        className={`nx-progress h-[26px] rounded-full transition-all duration-700 ${negative ? "down" : ""}`}
        style={{ width: `${Math.min(Math.abs(percent), 100)}%` }}
      />
      {/* Label sits over the whole track so a tiny bar doesn't hide white-on-grey text. */}
      <div
        className="absolute inset-0 text-center text-[12.5px] font-bold leading-[26px] tabular-nums"
        style={{ color: Math.abs(percent) >= 55 ? "#fff" : negative ? "#dc2626" : "var(--nx-heading)" }}
      >
        {label}
      </div>
    </div>
  );
}

// ── page ────────────────────────────────────────────────────────────────────
export default function CryptoPnlAnalysis() {
  const { user } = useAuth();
  const canSeeTargetSections = user?.mobile === "7667662644";
  const [targetOpen, setTargetOpen] = useState(false);
  const [view, setView] = useState<"analysis" | "daily">("analysis");
  // Both tabs stay mounted once opened (the inactive one is just hidden): switching back is instant instead of
  // rebuilding every chart of the page. The Daily Report is first mounted on its first visit (so it loads then).
  const [dailyOpened, setDailyOpened] = useState(false);
  const [data, setData] = useState<ApiResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [period, setPeriod] = useState<PeriodKey>("All");
  // "Custom" period: the From / To dates picked in the filter
  const [customRange, setCustomRange] = useState<[string, string] | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const [currency, setCurrency] = useState<Currency>(() => (localStorage.getItem(LS.currency) as Currency) || "INR");
  const [tz, setTz] = useState<"utc" | "ist">(() => (localStorage.getItem(LS.tz) as "utc" | "ist") || "utc");
  const [accounts, setAccounts] = useState<PnlAccount[]>([]);
  const [accountId, setAccountId] = useState<string>(() => localStorage.getItem(LS.account) || "");
  // Capital is remembered per account (each Delta account has its own capital).
  const [capitalInr, setCapitalInr] = useState<number>(0);
  const saveCapital = (v: number) => {
    setCapitalInr(v);
    if (accountId) localStorage.setItem(`${LS.capital}.${accountId}`, String(v));
  };
  const [targetPct, setTargetPct] = useState<number>(() => Number(localStorage.getItem(LS.target)) || 40);
  const [targetFy, setTargetFy] = useState<number>(() => fyStartYear(new Date()));
  const [equityGroup, setEquityGroup] = useState<Grouping>("day");
  const [ddGroup, setDdGroup] = useState<Grouping>("day");
  const [bothGroup, setBothGroup] = useState<Grouping>("day");
  const [calMonth, setCalMonth] = useState(() => ({ y: new Date().getFullYear(), m: new Date().getMonth() }));

  useEffect(() => { localStorage.setItem(LS.currency, currency); }, [currency]);
  useEffect(() => { localStorage.setItem(LS.tz, tz); }, [tz]);
  useEffect(() => {
    if (!accountId) return;
    localStorage.setItem(LS.account, accountId);
    setCapitalInr(Number(localStorage.getItem(`${LS.capital}.${accountId}`)) || 0);
  }, [accountId]);

  // Account dropdown: names come from Mongo crypto_pnl_accounts (no secrets).
  useEffect(() => {
    void (async () => {
      try {
        const res = await authFetch(PNL_ACCOUNTS_URL);
        const body = (await res.json().catch(() => null)) as { accounts?: PnlAccount[]; detail?: string } | null;
        if (!res.ok || !body?.accounts) throw new Error(body?.detail || `Request failed (${res.status})`);
        setAccounts(body.accounts);
        setAccountId((cur) => (body.accounts!.some((a) => a.id === cur) ? cur : body.accounts![0]?.id || ""));
      } catch (e) {
        setError(e instanceof Error ? e.message : "Failed to load accounts");
      }
    })();
  }, []);
  useEffect(() => { localStorage.setItem(LS.target, String(targetPct)); }, [targetPct]);

  const load = useCallback(async (refresh = false, full = false) => {
    if (!accountId) return;
    setLoading(true);
    setError("");
    try {
      const res = await authFetch(
        `${PNL_HISTORY_URL}?account_id=${encodeURIComponent(accountId)}&tz=${tz}${refresh ? "&refresh=true" : ""}${full ? "&full=true" : ""}`,
      );
      const body = (await res.json().catch(() => null)) as ApiResponse | null;
      if (!res.ok || !body || body.status !== "success") {
        throw new Error(body?.detail || `Request failed (${res.status})`);
      }
      setData(body);
    } catch (e) {
      setData(null); // never leave the previous account's numbers on screen
      setError(e instanceof Error ? e.message : "Failed to load PnL history");
    } finally {
      setLoading(false);
    }
  }, [tz, accountId]);
  useEffect(() => { void load(); }, [load]);

  // The API answers from its database right away and pulls new trades from Delta in the
  // background; while that runs, quietly fetch again (no loader) so the page catches up.
  const syncPolls = useRef(0);
  useEffect(() => { syncPolls.current = 0; }, [load]);
  useEffect(() => {
    if (!data?.sync?.syncing || syncPolls.current >= 5) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      syncPolls.current += 1;
      try {
        const res = await authFetch(`${PNL_HISTORY_URL}?account_id=${encodeURIComponent(accountId)}&tz=${tz}`);
        const body = (await res.json().catch(() => null)) as ApiResponse | null;
        if (!cancelled && res.ok && body?.status === "success") setData(body);
      } catch {
        // keep showing what we have
      }
    }, 3000);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [data, tz, accountId]);

  const rate = data?.usd_inr_rate || 85;
  const fx = currency === "INR" ? rate : 1;
  const { sym, money, short } = useMemo(() => makeFormatters(currency), [currency]);

  // Capital = what the user types in; until then it defaults to the Final Invested
  // Amount (deposits − withdrawals). Only used for % figures — never added to PnL.
  const investedInr = data?.capital ? Math.round(data.capital.net_invested * rate * 100) / 100 : 0;
  const capitalInrEffective = capitalInr > 0 ? capitalInr : investedInr;
  const capital = currency === "INR" ? capitalInrEffective : capitalInrEffective / rate;

  const allEntries: Entry[] = useMemo(
    () => (data?.daily || []).map((d) => ({ date: d.date, value: d.pnl * fx, charges: d.charges * fx, brokerage: (d.brokerage ?? d.charges) * fx, gst: (d.gst ?? 0) * fx })),
    [data, fx],
  );
  const today = useMemo(() => new Date(), []);
  const range = period === "Custom" ? customRange : periodRange(period, today);
  const inRange = (d: string) => !range || (d >= range[0] && d <= range[1]);
  const rangeLabel = period === "Custom" && customRange ? `${customRange[0]} → ${customRange[1]}` : periodLabel(period);
  const entries = useMemo(
    () => (range ? allEntries.filter((e) => e.date >= range[0] && e.date <= range[1]) : allEntries),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [allEntries, range?.[0], range?.[1]],
  );
  const stats = useMemo(() => computeStats(entries), [entries]);
  const totalCharges = entries.reduce((s, e) => s + e.charges, 0);
  const totalBrokerage = entries.reduce((s, e) => s + e.brokerage, 0);
  const totalGst = entries.reduce((s, e) => s + e.gst, 0);
  const pctOfCapital = (v: number) => (capital > 0 ? (v / capital) * 100 : 0);

  const fyOptions = useMemo(() => {
    const set = new Set<number>([fyStartYear(today)]);
    for (const e of allEntries) set.add(fyStartYear(parseDate(e.date)));
    return [...set].sort((a, b) => b - a);
  }, [allEntries, today]);

  // ── monthly totals (whole history — target section is FY-based, not period-based) ─
  // NET of charges (PnL − broker fee − GST): target "Achieved" / progress is checked
  // on what actually stays in the account, not gross PnL.
  const monthlyTotals = useMemo(() => {
    const map: Record<string, number> = {};
    for (const e of allEntries) map[e.date.slice(0, 7)] = (map[e.date.slice(0, 7)] || 0) + e.value - e.charges;
    return map;
  }, [allEntries]);

  const target = useMemo(() => {
    const totalTarget = (capital * targetPct) / 100;
    const fixed = totalTarget / 12;
    let carryForward = 0, totalAchieved = 0;
    const months = Array.from({ length: 12 }, (_, i) => {
      const y = i < 9 ? targetFy : targetFy + 1;
      const m = (3 + i) % 12;
      const actual = monthlyTotals[`${y}-${String(m + 1).padStart(2, "0")}`] ?? 0;
      let effective = carryForward < 0 ? fixed + Math.abs(carryForward) : fixed - carryForward;
      effective = Math.max(effective, 1);
      const carry = actual - effective;
      carryForward = carry;
      totalAchieved += actual;
      return { y, m, actual, effective, carry, percent: fixed ? (actual / fixed) * 100 : 0 };
    });
    const fyEnd = new Date(targetFy + 1, 2, 31, 23, 59, 59);
    const daysRemaining = Math.ceil((fyEnd.getTime() - Date.now()) / 86400000);
    return { totalTarget, fixed, months, totalAchieved, daysRemaining };
  }, [capital, targetPct, targetFy, monthlyTotals]);

  // ── weekday / monthly breakup tables ─────────────────────────────────────
  // Breakups carry PnL and charges per cell, so the tables can show PnL / Charges / Net.
  const weekdayByYear = useMemo(() => {
    const out: BreakupRows = {};
    for (const e of entries) {
      const d = parseDate(e.date);
      const y = String(d.getFullYear());
      out[y] ||= Object.fromEntries([...WEEKDAYS, "Total"].map((k) => [k, { pnl: 0, charges: 0 }]));
      for (const k of [WEEKDAYS[(d.getDay() + 6) % 7], "Total"]) {
        out[y][k].pnl += e.value;
        out[y][k].charges += e.charges;
      }
    }
    return out;
  }, [entries]);
  const monthByYear = useMemo(() => {
    const out: BreakupRows = {};
    for (const e of entries) {
      const d = parseDate(e.date);
      const y = String(d.getFullYear());
      out[y] ||= Object.fromEntries([...MONTHS, "Total"].map((k) => [k, { pnl: 0, charges: 0 }]));
      for (const k of [MONTHS[d.getMonth()], "Total"]) {
        out[y][k].pnl += e.value;
        out[y][k].charges += e.charges;
      }
    }
    return out;
  }, [entries]);

  // ── charts ────────────────────────────────────────────────────────────────
  // chart text / tooltip follow the app theme (display only)
  const { theme } = useTheme();
  const isDark = theme === "dark";
  const chartText = isDark ? "#9fb4b8" : "#3d4857";
  const baseChart = (colors: string[]): ApexOptions => ({
    chart: { toolbar: { show: false }, zoom: { enabled: false, allowMouseWheelZoom: false }, selection: { enabled: false }, fontFamily: "Inter, sans-serif", animations: { enabled: false }, foreColor: chartText },
    colors,
    stroke: { width: 2, curve: "straight" },
    dataLabels: { enabled: false },
    grid: { borderColor: "rgba(127,140,150,0.18)" },
    legend: { position: "bottom" },
    yaxis: { labels: { formatter: (v: number) => short(v) } },
    tooltip: { theme: isDark ? "dark" : "light", y: { formatter: (v: number) => money(v) } },
  });
  const equity = useMemo(() => equitySeries(entries, equityGroup), [entries, equityGroup]);
  // Calendar DD: each day's drawdown on the NET equity curve (PnL − charges,
  // cumulative) from its highest point so far — within the filtered range, like the calendar.
  const calendarDrawdowns = useMemo(
    () => new Map(equitySeries(entries.map((e) => ({ ...e, value: e.value - e.charges })), "day").map((p) => [p.label, p.dd])),
    [entries],
  );

  // Capital & Returns: deposits/withdrawals (never mixed into PnL) and each month's
  // return on the amount actually invested by that month's end.
  const capitalInfo = useMemo(() => {
    const cap = data?.capital;
    const allFlows = (cap?.flows || []).map((f) => ({ ...f, amount: f.amount * fx }));
    const flows = allFlows.filter((f) => inRange(f.date));
    // invested amount already in the account when the range starts
    const opening = range ? allFlows.filter((f) => f.date < range[0]).reduce((a, f) => a + (f.type === "deposit" ? f.amount : -f.amount), 0) : 0;
    const months = new Set<string>([...entries.map((e) => e.date.slice(0, 7)), ...flows.map((f) => f.date.slice(0, 7))]);
    let invested = opening;
    const rows = [...months].sort().map((m) => {
      const dep = flows.filter((f) => f.type === "deposit" && f.date.startsWith(m)).reduce((a, f) => a + f.amount, 0);
      const wd = flows.filter((f) => f.type === "withdrawal" && f.date.startsWith(m)).reduce((a, f) => a + f.amount, 0);
      invested += dep - wd;
      const es = entries.filter((e) => e.date.startsWith(m));
      const pnl = es.reduce((a, e) => a + e.value, 0);
      const charges = es.reduce((a, e) => a + e.charges, 0);
      const net = pnl - charges;
      return { month: m, dep, wd, invested, pnl, charges, net, ret: invested > 0 ? (net / invested) * 100 : 0 };
    });
    // whole history: the backend's own totals; a range: the flows inside it
    const deposits = range ? flows.filter((f) => f.type === "deposit").reduce((a, f) => a + f.amount, 0) : (cap?.deposits || 0) * fx;
    const withdrawals = range ? flows.filter((f) => f.type === "withdrawal").reduce((a, f) => a + f.amount, 0) : (cap?.withdrawals || 0) * fx;
    const finalInvested = range ? opening + deposits - withdrawals : (cap?.net_invested || 0) * fx;
    const totalNet = entries.reduce((a, e) => a + e.value - e.charges, 0);
    return {
      flows, rows, deposits, withdrawals, finalInvested, totalNet, opening,
      totalRet: finalInvested > 0 ? (totalNet / finalInvested) * 100 : 0,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, entries, fx, range?.[0], range?.[1]]);
  const [showFlows, setShowFlows] = useState(false);

  // Capital + cumulative PnL: invested amount as of each day (deposits − withdrawals
  // up to that day) plus cumulative PnL — once before charges, once after charges.
  // Current capital = Delta's live wallet balance (what the Delta app shows); falls back to
  // invested + net PnL when the balance call isn't available.
  const currentCapital = data?.wallet ? data.wallet.balance_usd * fx : null;
  const [capEqGroup, setCapEqGroup] = useState<Grouping>("day");
  const capitalEquity = useMemo(() => {
    const pnlByDate = new Map(entries.map((e) => [e.date, e]));
    const flowByDate = new Map<string, number>();
    for (const f of capitalInfo.flows) {
      flowByDate.set(f.date, (flowByDate.get(f.date) || 0) + (f.type === "deposit" ? f.amount : -f.amount));
    }
    const dates = [...new Set([...pnlByDate.keys(), ...flowByDate.keys()])].sort();
    let invested = capitalInfo.opening, cumGross = 0, cumNet = 0;
    const points: { label: string; invested: number; gross: number; net: number }[] = [];
    for (const d of dates) {
      invested += flowByDate.get(d) || 0;
      const e = pnlByDate.get(d);
      if (e) { cumGross += e.value; cumNet += e.value - e.charges; }
      const label = capEqGroup === "day" ? d : capEqGroup === "week" ? weekStartIso(d) : d.slice(0, 7);
      const point = { label, invested, gross: invested + cumGross, net: invested + cumNet };
      // grouped view keeps each week/month's closing value
      if (points.length && points[points.length - 1].label === label) points[points.length - 1] = point;
      else points.push(point);
    }
    // Anchor to the live Delta balance: shift the PnL curves by (live − last net value) so the
    // "with charges" line ends exactly at the wallet; invested capital is never shifted.
    const shift = currentCapital != null && points.length ? currentCapital - points[points.length - 1].net : 0;
    return shift ? points.map((q) => ({ ...q, gross: q.gross + shift, net: q.net + shift })) : points;
  }, [entries, capitalInfo.flows, capitalInfo.opening, capEqGroup, currentCapital]);
  // Peak capital: highest point of (invested + cumulative net PnL) day by day, and how far
  // the current value sits below it.
  const peakInfo = useMemo(() => {
    const pnlByDate = new Map(entries.map((e) => [e.date, e.value - e.charges]));
    const flowByDate = new Map<string, number>();
    for (const f of capitalInfo.flows) flowByDate.set(f.date, (flowByDate.get(f.date) || 0) + (f.type === "deposit" ? f.amount : -f.amount));
    const dates = [...new Set([...pnlByDate.keys(), ...flowByDate.keys()])].sort();
    let invested = capitalInfo.opening, cum = 0, peak = -Infinity, peakDate = "", cur = capitalInfo.opening;
    for (const d of dates) {
      invested += flowByDate.get(d) || 0;
      cum += pnlByDate.get(d) || 0;
      cur = invested + cum;
      if (cur > peak) { peak = cur; peakDate = d; }
    }
    if (!dates.length) return { peak: 0, peakDate: "", current: 0, dd: 0, ddPct: 0 };
    // Anchor the curve to the live Delta balance: shift every point by (live − formula-current)
    // so "current" equals the Delta wallet and the peak/drawdown come from the same base.
    const shift = currentCapital != null ? currentCapital - cur : 0;
    peak += shift; cur += shift;
    const dd = Math.max(peak - cur, 0);
    return { peak, peakDate, current: cur, dd, ddPct: peak > 0 ? (dd / peak) * 100 : 0 };
  }, [entries, capitalInfo.flows, capitalInfo.opening, currentCapital]);
  // Same curve after charges (broker fee + GST) — shown as a 2nd line on Net PNL Equity.
  const equityNet = useMemo(
    () => equitySeries(entries.map((e) => ({ ...e, value: e.value - e.charges })), equityGroup),
    [entries, equityGroup],
  );
  const ddSeries = useMemo(() => equitySeries(entries, ddGroup), [entries, ddGroup]);
  const both = useMemo(() => equitySeries(entries, bothGroup), [entries, bothGroup]);

  const weekdayPie = useMemo(() => {
    const sums: Record<string, number> = {};
    for (const e of entries) {
      const name = WEEKDAY_FULL[parseDate(e.date).getDay()];
      sums[name] = (sums[name] || 0) + e.value;
    }
    const labels = Object.keys(sums);
    return { labels, actual: labels.map((l) => sums[l]) };
  }, [entries]);
  // Local Daily Report rows: capital (page capital, or invested amount) + cumulative net PnL per
  // trading day. Deposits/withdrawals are kept out, so weekly / monthly PnL is pure trading PnL.
  const [breakupTab, setBreakupTab] = useState<"weekly" | "monthly">("weekly");
  const dailyReportRows = useMemo<DailyReportRow[]>(() => {
    if (!entries.length) return [];
    const sorted = [...entries].sort((a, b) => a.date.localeCompare(b.date));
    const base = capital > 0 ? capital : capitalInfo.finalInvested;
    const rows: DailyReportRow[] = [];
    const start = addDays(parseDate(sorted[0].date), -1);
    let value = base;
    rows.push({ date: toIso(start), portfolio_value: +value.toFixed(2), daily_pnl: 0, daily_roi: 0, index_level: 0, index_change: 0, index_change_pct: 0 });
    for (const e of sorted) {
      const pnl = e.value - e.charges;
      const prev = value;
      value += pnl;
      rows.push({
        date: e.date,
        portfolio_value: +value.toFixed(2),
        daily_pnl: +pnl.toFixed(2),
        daily_roi: prev > 0 ? +((pnl / prev) * 100).toFixed(4) : 0,
        index_level: 0, index_change: 0, index_change_pct: 0,
      });
    }
    return rows;
  }, [entries, capital, capitalInfo.finalInvested]);
  // Daily PnL panel's weekday chart: per weekday, PnL before and after charges
  const weekdayTotals = useMemo(() => {
    const rows = [1, 2, 3, 4, 5, 6, 0].map((wd) => ({ wd, name: WEEKDAY_FULL[wd], days: 0, gross: 0, charges: 0 }));
    for (const e of entries) {
      const row = rows.find((r) => r.wd === parseDate(e.date).getDay())!;
      row.days += 1;
      row.gross += e.value;
      row.charges += e.charges;
    }
    return rows.map((r) => ({ ...r, net: r.gross - r.charges }));
  }, [entries]);

  const showLoader = !data && loading; // first load / account change: the loading card replaces the analysis (the top bar stays)

  const heatYears = [...new Set(entries.map((e) => e.date.slice(0, 4)))].sort();
  const entryByDate = new Map(entries.map((e) => [e.date, e]));
  const posMax = Math.max(0, ...entries.map((e) => e.value));
  const negMin = Math.min(0, ...entries.map((e) => e.value));

  return (
    <>
      <PageMeta title="Crypto PnL Analysis | Algo Admin" description="Realized PnL analysis of the connected Delta Exchange account" />
      <div className="font-body text-body">
        {/* top navbar: period filters (flat.php navbar) */}
        <nav className="nx-fade-up mb-4 flex flex-wrap items-center gap-1 rounded-xl border border-border bg-card shadow-[0_1px_2px_rgba(16,24,40,0.05)] px-4 py-2.5">
          <select
            value={accountId}
            onChange={(e) => { setData(null); setAccountId(e.target.value); }}
            className="mr-3 rounded-xl border border-border bg-card px-3 py-1.5 text-heading focus:border-primary focus:outline-none text-[0.9rem] font-semibold text-heading"
            title="Delta account"
          >
            {accounts.length === 0 && <option value="">Loading accounts…</option>}
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>{a.name}{a.ready ? "" : " (API secret missing)"}</option>
            ))}
          </select>
          <div className="mr-4 flex items-center gap-2">
            <span className="font-heading text-[1.3rem] font-extrabold text-primary">truePnL</span>
            <span className="text-xs text-muted">Delta Exchange</span>
          </div>
          <DateFilter
            period={period}
            customRange={customRange}
            open={moreOpen}
            onOpenChange={setMoreOpen}
            onApply={(p, custom) => {
              setCustomRange(custom);
              setPeriod(p);
              // show the last month of the chosen range in the calendar
              const end = p === "Custom" ? custom?.[1] : periodRange(p, today)?.[1];
              if (end) setCalMonth({ y: Number(end.slice(0, 4)), m: Number(end.slice(5, 7)) - 1 });
            }}
          />
          <div className="ml-auto flex flex-wrap items-center gap-2 text-[0.8rem]">
            <Toggle options={[["INR", "₹ INR"], ["USD", "$ USD"]]} value={currency} onChange={(v) => setCurrency(v as Currency)} />
            <Toggle options={[["utc", "UTC day"], ["ist", "IST day"]]} value={tz} onChange={(v) => setTz(v as "utc" | "ist")} />
            {data?.sync?.last_sync_at && (
              <span className="hidden text-[11.5px] text-muted lg:inline" title={`Stored: ${data.sync.wallet_rows} ledger rows, ${data.sync.order_rows} orders${data.sync.last_full_sync_at ? ` · full sync ${new Date(data.sync.last_full_sync_at).toLocaleString()}` : ""}`}>
                {data.sync.error ? <span style={{ color: RED }}>Sync failed — showing saved data · </span> : null}
                Synced {new Date(data.sync.last_sync_at).toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}
              </span>
            )}
            <button
              type="button"
              onClick={() => void load(true)}
              disabled={loading}
              title="Fetch only the new rows from Delta since the last sync"
              className="nx-btn nx-btn-primary h-8 px-4 text-[12.5px]"
            >
              {loading ? "Syncing…" : "Refresh"}
            </button>
            {user?.is_admin && (
              <button
                type="button"
                onClick={() => { if (window.confirm("Re-download the full history from Delta? This can take a while.")) void load(true, true); }}
                disabled={loading}
                title="Re-download the whole history from Delta and rebuild the saved copy"
                className="nx-btn nx-btn-outline h-8 px-3 text-[12.5px]"
              >
                Full resync
              </button>
            )}
          </div>
        </nav>

        <div className="mb-3 flex gap-2">
          {([["analysis", "PnL Analysis"], ["daily", "Daily Report"]] as const).map(([k, label]) => (
            <button key={k} type="button" onClick={() => { if (k === "daily") setDailyOpened(true); setView(k); }}
              className={`rounded-xl border px-4 py-2 text-[0.88rem] font-semibold ${view === k ? "border-primary bg-primary text-white" : "border-border bg-card text-body hover:text-primary"}`}>{label}</button>
          ))}
        </div>
        {dailyOpened && accountId && <div hidden={view !== "daily"}><DailyReportPanel accountId={accountId} range={range} /></div>}
        {showLoader && view === "analysis" && <LoadingCard title="Loading PnL analysis…" hint="Fetching the Delta ledger and building the report." />}
        <div hidden={view === "daily" || showLoader}>

        {/* breadcrumb card */}
        <div className="mb-3 rounded-xl border border-border bg-card shadow-[0_1px_2px_rgba(16,24,40,0.05)] px-5 py-3 text-[0.85rem]">
          <span className="text-primary">Crypto</span>
          <span className="mx-2 text-muted">»</span>
          <span>PnL Analysis</span>
          <span className="mx-2 text-muted">»</span>
          <span className="font-medium text-heading">{rangeLabel}</span>
          {range && <span className="ml-2 text-muted">({range[0]} → {range[1]})</span>}
          {data && (
            <span className="float-right text-muted">
              Data {data.first_date} → {data.last_date} · {data.tz.toUpperCase()} days · ₹{rate}/$ · PnL excludes charges
            </span>
          )}
        </div>

        {error && <div className="mb-4 rounded-2xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-red-600">{error}</div>}

        {/* ── Profit % carry-forward sections: only for the owner mobile, collapsed by default ── */}
        {canSeeTargetSections && (
          <div className="mb-4">
            <button
              type="button"
              onClick={() => setTargetOpen((v) => !v)}
              className="mb-3 flex w-full items-center justify-between rounded-xl border border-border bg-card px-5 py-3 text-left font-heading text-[15px] font-bold text-heading"
            >
              <span>Profit Percentage (with / without carry forward Month)</span>
              <span className="text-[12px] text-muted">{targetOpen ? "Collapse ▲" : "Expand ▼"}</span>
            </button>
            {targetOpen && (
              <div>
        {/* capital / target settings */}
        <div className="mb-4 flex flex-wrap items-end gap-4 rounded-xl border border-border bg-card shadow-[0_1px_2px_rgba(16,24,40,0.05)] px-5 py-3 text-[0.85rem]">
          <label className="flex flex-col gap-1">
            <span className="font-medium text-heading">Capital (₹)</span>
            <input
              type="number"
              min={0}
              value={capitalInrEffective || ""}
              onChange={(e) => saveCapital(Number(e.target.value) || 0)}
              className="w-40 rounded-xl border border-border bg-card px-3 py-1.5 text-heading focus:border-primary focus:outline-none"
            />
          </label>
          {capitalInr > 0 && investedInr > 0 && capitalInr !== investedInr ? (
            <button
              type="button"
              onClick={() => saveCapital(0)}
              className="pb-1 text-[0.8rem] text-primary hover:underline"
            >
              Use final invested amount (₹{investedInr.toLocaleString("en-IN")})
            </button>
          ) : (
            capitalInr === 0 && investedInr > 0 && <span className="pb-1 text-[0.8rem] text-muted">= Final invested amount (deposits − withdrawals)</span>
          )}
          <label className="flex flex-col gap-1">
            <span className="font-medium text-heading">Yearly target %</span>
            <input
              type="number"
              min={1}
              value={targetPct}
              onChange={(e) => setTargetPct(Number(e.target.value) || 0)}
              className="w-24 rounded-xl border border-border bg-card px-3 py-1.5 text-heading focus:border-primary focus:outline-none"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-medium text-heading">Target FY</span>
            <select
              value={targetFy}
              onChange={(e) => setTargetFy(Number(e.target.value))}
              className="rounded-xl border border-border bg-card px-3 py-1.5 text-heading focus:border-primary focus:outline-none"
            >
              {fyOptions.map((y) => <option key={y} value={y}>FY {y}-{String(y + 1).slice(2)}</option>)}
            </select>
          </label>
        </div>

        {/* ── Profit % with carry forward ── */}
        <div className="nx-rise mb-4 rounded-xl border border-border bg-card p-5 shadow-[0_1px_2px_rgba(16,24,40,0.05)]">
          <div className="nx-section-head"><span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" className="h-[18px] w-[18px]"><path d="M3 17l6-6 4 4 8-8" /><path d="M14 7h7v7" /></svg></span><div><div className="font-heading text-[17px] font-bold text-heading">Profit Percentage with carry forward Month</div><div className="text-[12px] text-muted">Any shortfall in a month is carried into the next month&apos;s target</div></div></div>
          <div className="mt-2 grid gap-4 md:grid-cols-[5fr_7fr]">
            <div className="rounded-lg bg-surface-alt/60 p-4 text-left text-[14px] leading-7 text-heading">
              🧾 Total Target: {money(target.totalTarget, 0)} ({targetPct}% of capital)<br />
              ✅ Total Achieved (net of charges): {money(target.totalAchieved)} ({target.totalTarget ? ((target.totalAchieved / target.totalTarget) * 100).toFixed(2) : "0.00"}% of target)<br />
              ⏳ Days Remaining: {target.daysRemaining > 0 ? target.daysRemaining : "Goal date passed"}
            </div>
            <div className="mt-4">
              {(() => {
                const p = target.totalTarget ? (target.totalAchieved / target.totalTarget) * 100 : 0;
                const prog = Math.min(p, 100);
                return (
                  <>
                    <ProgressBar percent={prog} label={`${prog.toFixed(2)}%`} negative={p < 0} />
                    <div className="text-left text-[13px] text-body">
                      Progress: {money(target.totalAchieved)} ({prog.toFixed(2)}%) of {money(target.totalTarget, 0)} ({(100 - prog).toFixed(2)}%) |{" "}
                      {target.daysRemaining >= 0 ? `${target.daysRemaining} days remaining` : "🎯 Goal date passed"}
                    </div>
                  </>
                );
              })()}
            </div>
          </div>
        </div>
        <div className="nx-stagger mb-4 grid gap-4 sm:grid-cols-2 md:grid-cols-4">
          {target.months.map((mo) => (
            <TargetCard key={`c-${mo.y}-${mo.m}`} corner={3} title={`${MONTHS[mo.m]} ${mo.y}`} percent={mo.percent}>
              <Info label="📌 Fixed Target:" value={`${money(target.fixed, 0)} (${pctOfCapital(target.fixed).toFixed(2)}%)`} />
              <Info label="🎯 Effective Target:" value={`${money(Math.round(mo.effective), 0)} (${pctOfCapital(mo.effective).toFixed(2)}%)`} />
              <Info label="💰 Achieved (net of charges):" value={`${money(mo.actual)} (${pctOfCapital(mo.actual).toFixed(2)}%)`} />
              <Info label="🔁 Carry Forward:" value={`${money(Math.round(mo.carry), 0)} (${pctOfCapital(mo.carry).toFixed(2)}%)`} />
            </TargetCard>
          ))}
        </div>

        {/* ── Profit % without carry forward ── */}
        <div className="mb-3"><SectionBanner>Profit Percentage without carry forward Month</SectionBanner></div>
        <div className="nx-stagger mb-4 grid gap-4 sm:grid-cols-2 md:grid-cols-4">
          {target.months.map((mo) => (
            <TargetCard key={`n-${mo.y}-${mo.m}`} corner={6} title={`${MONTHS[mo.m]} ${mo.y}`} percent={mo.percent}>
              <Info label="📌 Fixed Target:" value={`${money(target.fixed, 0)} (${pctOfCapital(target.fixed).toFixed(2)}%)`} />
              <Info label="💰 Achieved (net of charges):" value={`${money(mo.actual)} (${pctOfCapital(mo.actual).toFixed(2)}%)`} />
            </TargetCard>
          ))}
        </div>

              </div>
            )}
          </div>
        )}

        {/* ── performance summary: one card, 4 key numbers + charges line ── */}
        <div className="nx-stagger mb-4 grid gap-4 grid-cols-2 xl:grid-cols-4">
            <Kpi icon="💼" label="Capital" hint="Starting capital for this view">{money(capital, 0)}</Kpi>
            <Kpi icon="💰" label="Current capital" hint="Live Delta wallet balance"
              tone={(currentCapital ?? peakInfo.current) >= capitalInfo.finalInvested ? "success" : "danger"}>{money(currentCapital ?? peakInfo.current, 0)}</Kpi>
            <Kpi icon="📈" label="Realised PnL" hint="Before charges" tone={stats.total < 0 ? "danger" : "success"}
              sub={`${pctOfCapital(stats.total).toFixed(2)}%`}>{money(stats.total)}</Kpi>
            <Kpi icon="✅" label="Net PnL" hint="After all charges" tone={stats.total - totalCharges < 0 ? "danger" : "success"}
              sub={`${pctOfCapital(stats.total - totalCharges).toFixed(2)}%`}>{money(stats.total - totalCharges)}</Kpi>
        </div>

        {/* ── highlights: win rate, best day, worst day (single row, 2 lines each) ── */}
        <div className="nx-stagger mb-4 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          <Kpi icon="🎯" label={`Win rate · ${stats.days} days`} tone={stats.days === 0 ? undefined : stats.winRate >= 50 ? "success" : "danger"}
            sub={`${stats.winCount}W · ${stats.loseCount}L${stats.flatCount ? ` · ${stats.flatCount}F` : ""}`}
            bar={stats.days > 0 ? stats.winRate : 0}>{stats.winRate.toFixed(1)}%</Kpi>
          <Kpi icon="🏆" label="Best day" tone="success" aside={dayAside(stats.maxProfitDate)}>{money(stats.maxProfit)}</Kpi>
          <Kpi icon="⚠️" label="Worst day" tone="danger" aside={dayAside(stats.maxLossDate)}>{money(stats.maxLoss)}</Kpi>
          <Kpi icon="⚖️" label="PnL / Drawdown" hint="Realised PnL ÷ max drawdown">{Number.isFinite(stats.pnlToDd) ? stats.pnlToDd.toFixed(2) : "∞"}</Kpi>
        </div>

        {/* ── row 3: profit factor, payoff ratio, peak capital ── */}
        <div className="nx-stagger mb-4 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          <Kpi icon="🧮" label="Profit factor" hint="Gross profit ÷ gross loss" tone={stats.profitFactor >= 1 ? "success" : "danger"}>{Number.isFinite(stats.profitFactor) ? stats.profitFactor.toFixed(2) : "∞"}</Kpi>
          <Kpi icon="⚔️" label="Payoff ratio (avg win ÷ avg loss)" hint="Average profit on a win day ÷ average loss on a loss day" tone={stats.payoff >= 1 ? "success" : "danger"}>{Number.isFinite(stats.payoff) ? stats.payoff.toFixed(2) : "∞"}</Kpi>
          <PeakCard className="md:col-span-2" gainPct={capital > 0 ? pctOfCapital(peakInfo.peak - capital) : null} peak={peakInfo.peak} peakDate={peakInfo.peakDate} current={peakInfo.current} dd={peakInfo.dd} ddPct={peakInfo.ddPct} money={money} />
        </div>

        {/* ── capital & returns (deposits/withdrawals kept out of PnL) ── */}
        <Panel title="Capital & Returns" className="mb-4">
          <div className="grid gap-4 md:grid-cols-3">
            <StatGroup title="🏦 Capital flow">
              <Info label="Total deposited" value={money(capitalInfo.deposits)} />
              <Info label="Total withdrawn" value={money(capitalInfo.withdrawals)} />
              <Info label="Final invested amount" value={money(capitalInfo.finalInvested)} />
            </StatGroup>
            <StatGroup title="📈 Returns">
              <Info label="Realised PnL (before charges)" value={money(stats.total)} tone={stats.total < 0 ? "danger" : "success"} />
              <Info label="Net PnL (after charges)" value={money(capitalInfo.totalNet)} tone={capitalInfo.totalNet < 0 ? "danger" : "success"} />
              <Info label="Overall return" value={`${capitalInfo.totalRet.toFixed(2)}%`} tone={capitalInfo.totalRet < 0 ? "danger" : "success"} />
            </StatGroup>
            <StatGroup title="🧾 Charges">
              <Info label="Broker charges" value={money(totalBrokerage)} tone="danger" />
              <Info label="GST (govt charges)" value={money(totalGst)} tone="danger" />
              <Info label="Total charges" value={money(totalCharges)} tone="danger" />
            </StatGroup>
          </div>
        </Panel>

        {/* ── statistics ── */}
        <Panel title="Statistics" className="mb-4">
          <div className="grid gap-4 md:grid-cols-3">
            <StatGroup title="📅 Streaks">
              <Info label="Max winning streak" value={`${stats.longestWin} days`} tone="success" />
              <Info label="Max losing streak" value={`${stats.longestLose} days`} tone="danger" />
              <Info label="Win days" value={String(stats.winCount)} tone="success" />
              <Info label="Loss days" value={String(stats.loseCount)} tone="danger" />
            </StatGroup>
            <StatGroup title="💰 Profit quality">
              <Info label="Gross profit" value={money(stats.grossProfit)} tone="success" />
              <Info label="Gross loss" value={money(stats.grossLoss)} tone="danger" />
            </StatGroup>
            <StatGroup title="📊 Averages & risk">
              <Info label="Avg daily PnL" value={money(stats.avgDaily)} tone={stats.avgDaily < 0 ? "danger" : "success"} />
              <Info label="Avg on profit days" value={money(stats.avgWin)} tone="success" />
              <Info label="Avg on loss days" value={money(stats.avgLoss)} tone="danger" />
              <Info label="Max drawdown" value={`${money(stats.maxDD)} (${pctOfCapital(stats.maxDD).toFixed(2)}%)`} tone="danger" />
            </StatGroup>
          </div>
        </Panel>

        {/* ── weekly / monthly breakups (tabs) ── */}
        <Panel
          title="Breakups"
          className="mb-4"
          actions={<Toggle options={[["weekly", "Weekly Breakups"], ["monthly", "Monthly Breakups"]]} value={breakupTab} onChange={(v) => setBreakupTab(v as "weekly" | "monthly")} />}
        >
          {breakupTab === "weekly"
            ? <BreakupTable columns={WEEKDAYS} rows={weekdayByYear} short={short} money={money} pct={pctOfCapital} noun="weekdays" />
            : <BreakupTable columns={MONTHS} rows={monthByYear} short={short} money={money} pct={pctOfCapital} noun="months" />}
        </Panel>

        {/* ── heatmap ── */}
        <Panel title="Heatmap" className="mb-4">
          {heatYears.length === 0 ? <Empty /> : (
            <div className="space-y-6 overflow-x-auto">
              {heatYears.map((y) => (
                <YearHeatmap key={y} year={Number(y)} entries={entryByDate} posMax={posMax} negMin={negMin} money={money} />
              ))}
              <div className="flex items-center justify-center gap-2 text-[12px]">
                <span style={{ color: RED }}>{money(negMin)}</span>
                <span className="h-3 w-48 rounded-full" style={{ background: "linear-gradient(90deg,#e74c3c,#eeeeee,#2ecc71)" }} />
                <span style={{ color: GREEN }}>{money(posMax)}</span>
              </div>
            </div>
          )}
        </Panel>

        {/* ── month calendar (full width) ── */}
        <Panel title="Calendar PNL" className="mb-4">
            <MonthCalendar
              year={calMonth.y}
              month={calMonth.m}
              onChange={(y, m) => setCalMonth({ y, m })}
              years={fyOptions.flatMap((y) => [y, y + 1]).filter((v, i, a) => a.indexOf(v) === i).sort()}
              values={new Map(entries.map((e) => [e.date, e.value]))}
              charges={new Map(entries.map((e) => [e.date, e.charges]))}
              drawdowns={calendarDrawdowns}
              capital={capital}
              money={money}
            />
        </Panel>

        {/* ── capital + cumulative PnL (full width, before Net PNL Equity) ── */}
        <Panel
          title="Capital + Cumulative PnL"
          className="mb-4"
          actions={
            <div className="flex flex-wrap items-center gap-2 text-[12px]">
              {capitalEquity.length > 0 && (() => {
                const last = capitalEquity[capitalEquity.length - 1];
                return (
                  <>
                    <SummaryChip inline label="Invested capital" value={money(last.invested)} />
                    <SummaryChip inline label="Capital + PnL (without charges)" value={money(last.gross)} color={pnlColor(last.gross - last.invested)} />
                    <SummaryChip inline label="Capital + PnL (with charges)" value={money(last.net)} color={pnlColor(last.net - last.invested)} />
                  </>
                );
              })()}
              <GroupingButtons value={capEqGroup} onChange={setCapEqGroup} />
            </div>
          }
        >
          {capitalEquity.length === 0 ? <Empty /> : (
            <>
              <Chart
                type="line"
                height={420}
                series={[
                  { name: "Capital + PnL (without charges)", data: capitalEquity.map((p) => +p.gross.toFixed(2)) },
                  { name: "Capital + PnL (with charges)", data: capitalEquity.map((p) => +p.net.toFixed(2)) },
                  { name: "Invested capital", data: capitalEquity.map((p) => +p.invested.toFixed(2)) },
                ]}
                options={{
                  ...baseChart(["#28a745", "#05a4bf", "#7b8794"]),
                  stroke: { width: [2.5, 2.5, 2], curve: "straight", dashArray: [0, 0, 6] },
                  title: { text: "Account value = invested capital + cumulative PnL", style: { fontWeight: 500 } },
                  xaxis: { categories: capitalEquity.map((p) => prettyLabel(p.label, capEqGroup)), tickAmount: 12, labels: { rotate: -45 } },
                }}
              />
              <div className="mt-1 text-[11px] text-muted">
                Invested capital = deposits − withdrawals up to that day (dashed grey) · Green = capital + PnL before charges · Blue = capital + PnL after broker fee + GST
              </div>
            </>
          )}
        </Panel>

        <div className="mb-4 grid gap-4 lg:grid-cols-2">
          {/* ── equity ── */}
          <Panel title="Net PNL Equity" actions={<GroupingButtons value={equityGroup} onChange={setEquityGroup} />}>
            {equity.length === 0 ? <Empty /> : (
              <Chart
                type="line"
                height={420}
                series={[
                  { name: "PnL (without charges)", data: equity.map((p) => +p.cum.toFixed(2)) },
                  { name: "PnL (with charges)", data: equityNet.map((p) => +p.cum.toFixed(2)) },
                ]}
                options={{ ...baseChart(["#28a745", "#05a4bf"]), title: { text: "Net PnL Line Chart", style: { fontWeight: 500 } }, xaxis: { categories: equity.map((p) => prettyLabel(p.label, equityGroup)), tickAmount: 10, labels: { rotate: -45 } } }}
              />
            )}
          </Panel>

          {/* ── drawdown ── */}
          <Panel title="Drawdown" actions={<GroupingButtons value={ddGroup} onChange={setDdGroup} />}>
            {ddSeries.length === 0 ? <Empty /> : (
              <Chart
                type="area"
                height={420}
                series={[{ name: "Drawdown", data: ddSeries.map((p) => +p.dd.toFixed(2)) }]}
                options={{
                  ...baseChart(["#dc3545"]),
                  title: { text: "Drawdown (Negative Values)", style: { fontWeight: 500 } },
                  fill: { type: "solid", opacity: 0.15 },
                  xaxis: { categories: ddSeries.map((p) => prettyLabel(p.label, ddGroup)), tickAmount: 10, labels: { rotate: -45 } },
                  yaxis: { max: 0, labels: { formatter: (v: number) => short(v) } },
                }}
              />
            )}
          </Panel>

          {/* ── PnL vs DD ── */}
          <Panel title="PnL vs DD" actions={<GroupingButtons value={bothGroup} onChange={setBothGroup} />}>
            {both.length === 0 ? <Empty /> : (
              <Chart
                type="line"
                height={420}
                series={[
                  { name: "PnL", data: both.map((p) => +p.cum.toFixed(2)) },
                  { name: "Drawdown", data: both.map((p) => +p.dd.toFixed(2)) },
                ]}
                options={{ ...baseChart(["green", "red"]), stroke: { width: 2, curve: "smooth" }, title: { text: "PnL vs Drawdown", style: { fontWeight: 500 } }, xaxis: { categories: both.map((p) => prettyLabel(p.label, bothGroup)), tickAmount: 10, labels: { rotate: -45 } } }}
              />
            )}
          </Panel>

          {/* ── weekday pie ── */}
          <Panel title="Weekly PNL">
            {weekdayPie.labels.length === 0 ? <Empty /> : (
              <Pie3D
                labels={weekdayPie.labels}
                values={weekdayPie.actual}
                colors={["#05a4bf", "#22c55e", "#4cc3d6", "#f59e0b", "#8b5cf6", "#0b3a44", "#ef4444"]}
                money={money}
              />
            )}
          </Panel>

          <Panel title="Daily PnL" className="lg:col-span-2">
            <div className="grid gap-5 lg:grid-cols-2 xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)_minmax(0,1fr)]">
              <div className="min-w-0">
                {entries.length === 0 ? <Empty /> : (
                  <Chart
                    type="bar"
                    height={380}
                    series={[{ name: "Daily PnL", data: entries.map((e) => +e.value.toFixed(2)) }]}
                    options={{
                      ...baseChart([GREEN]),
                      title: { text: "Daily PnL", style: { fontWeight: 500 } },
                      plotOptions: { bar: { colors: { ranges: [{ from: -1e12, to: -0.000001, color: RED }] } } },
                      xaxis: { categories: entries.map((e) => prettyLabel(e.date, "day")), tickAmount: 12, labels: { rotate: -45 } },
                    }}
                  />
                )}
              </div>
              <div className="min-w-0 border-t border-border pt-4 xl:border-l xl:border-t-0 xl:pl-5 xl:pt-0">
                {entries.length === 0 ? <Empty /> : (
                  <>
                    <Chart
                      type="bar"
                      height={380}
                      series={[{ name: "Without charges", data: weekdayTotals.map((r) => +r.gross.toFixed(2)) }]}
                      options={{
                        ...baseChart([GREEN]),
                        title: { text: "Weekday PnL (without charges)", style: { fontWeight: 500 } },
                        plotOptions: { bar: { colors: { ranges: [{ from: -1e12, to: -0.000001, color: RED }] } } },
                        xaxis: { categories: weekdayTotals.map((r) => r.name.slice(0, 3)) },
                        tooltip: {
                          theme: isDark ? "dark" : "light",
                          x: { formatter: (_v: number, o: { dataPointIndex: number }) => `${weekdayTotals[o.dataPointIndex].name} · ${weekdayTotals[o.dataPointIndex].days} days` },
                          y: { formatter: (v: number) => money(v) },
                        },
                      }}
                    />
                    <div className="mt-1 text-right text-[12px] text-muted">
                      Total without charges <b className="tabular-nums" style={{ color: pnlColor(weekdayTotals.reduce((t, r) => t + r.gross, 0)) }}>{money(weekdayTotals.reduce((t, r) => t + r.gross, 0))}</b>
                    </div>
                  </>
                )}
              </div>
              <div className="min-w-0 border-t border-border pt-4 xl:border-l xl:border-t-0 xl:pl-5 xl:pt-0">
                {entries.length === 0 ? <Empty /> : (
                  <>
                    <Chart
                      type="bar"
                      height={380}
                      series={[{ name: "With charges", data: weekdayTotals.map((r) => +r.net.toFixed(2)) }]}
                      options={{
                        ...baseChart([GREEN]),
                        title: { text: "Weekday PnL (with charges)", style: { fontWeight: 500 } },
                        plotOptions: { bar: { colors: { ranges: [{ from: -1e12, to: -0.000001, color: RED }] } } },
                        xaxis: { categories: weekdayTotals.map((r) => r.name.slice(0, 3)) },
                        tooltip: {
                          theme: isDark ? "dark" : "light",
                          x: { formatter: (_v: number, o: { dataPointIndex: number }) => `${weekdayTotals[o.dataPointIndex].name} · ${weekdayTotals[o.dataPointIndex].days} days` },
                          y: { formatter: (v: number) => money(v) },
                        },
                      }}
                    />
                    <div className="mt-1 text-right text-[12px] text-muted">
                      Total with charges <b className="tabular-nums" style={{ color: pnlColor(weekdayTotals.reduce((t, r) => t + r.net, 0)) }}>{money(weekdayTotals.reduce((t, r) => t + r.net, 0))}</b>
                    </div>
                  </>
                )}
              </div>
            </div>
          </Panel>
        </div>

        {/* ── Local Daily Report (daily / weekly / monthly) ── */}
        {dailyReportRows.length > 0 && (
          <div className="mb-4">
            <DailyReportTable rows={dailyReportRows} symbol={sym} hideIndex title="Local Daily Report" caption="net PnL & capital" valueLabel="Capital + Net PnL" />
          </div>
        )}

        {/* ── month-wise return on invested amount: admin + owner (7667662644), bottom of the page ── */}
        {(user?.is_admin || canSeeTargetSections) && (
        <Panel title="Month-wise return on invested amount" className="mb-4">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-[12.5px]">
              <thead>
                <tr className="bg-surface-alt text-left text-[11px] font-bold uppercase tracking-wide text-body">
                  <th className="px-3 py-2.5 first:rounded-l-xl">Month</th>
                  <th className="px-3 py-2.5 text-right">Deposited</th>
                  <th className="px-3 py-2.5 text-right">Withdrawn</th>
                  <th className="px-3 py-2.5 text-right">Invested (month end)</th>
                  <th className="px-3 py-2.5 text-right">PnL</th>
                  <th className="px-3 py-2.5 text-right">Charges</th>
                  <th className="px-3 py-2.5 text-right">Net PnL</th>
                  <th className="px-3 py-2.5 text-right last:rounded-r-xl">Return %</th>
                </tr>
              </thead>
              <tbody>
                {capitalInfo.rows.map((r) => {
                  const [yy, mm] = r.month.split("-");
                  return (
                    <tr key={r.month} className="border-b border-border transition-colors hover:bg-surface-alt/50">
                      <td className="px-3 py-2.5 font-medium text-heading">{MONTHS[Number(mm) - 1]} {yy}</td>
                      <td className="px-3 py-2.5 text-right">{r.dep ? money(r.dep) : "—"}</td>
                      <td className="px-3 py-2.5 text-right">{r.wd ? money(r.wd) : "—"}</td>
                      <td className="px-3 py-2.5 text-right font-semibold">{money(r.invested)}</td>
                      <td className="px-3 py-2.5 text-right" style={{ color: pnlColor(r.pnl) }}>{money(r.pnl)}</td>
                      <td className="px-3 py-2.5 text-right" style={{ color: RED }}>{r.charges ? `-${money(r.charges)}` : "—"}</td>
                      <td className="px-3 py-2.5 text-right font-semibold" style={{ color: pnlColor(r.net) }}>{money(r.net)}</td>
                      <td className="px-3 py-2.5 text-right font-bold" style={{ color: pnlColor(r.ret) }}>{r.invested > 0 ? `${r.ret.toFixed(2)}%` : "—"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="mt-2 text-[11px] text-muted">
            Invested = total deposited − total withdrawn up to that month's end · Return % = Net PnL (after charges) ÷ Invested
          </div>

          <button type="button" onClick={() => setShowFlows((v) => !v)} className="nx-btn nx-btn-outline mt-4 h-8 px-4 text-xs">
            {showFlows ? "Hide" : "Show"} all deposits & withdrawals ({capitalInfo.flows.length})
          </button>
          {showFlows && (
            <div className="mt-2 overflow-x-auto">
              <table className="w-full min-w-[420px] text-[12.5px]">
                <thead>
                  <tr className="bg-surface-alt text-left text-[11px] font-bold uppercase tracking-wide text-body">
                    <th className="px-3 py-2.5 first:rounded-l-xl">Date</th>
                    <th className="px-3 py-2.5 first:rounded-l-xl">Time ({data?.tz.toUpperCase()})</th>
                    <th className="px-3 py-2.5 first:rounded-l-xl">Type</th>
                    <th className="px-3 py-2.5 text-right last:rounded-r-xl">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {capitalInfo.flows.map((f, i) => (
                    <tr key={i} className="border-b border-border transition-colors hover:bg-surface-alt/50">
                      <td className="px-3 py-2.5">{f.date}</td>
                      <td className="px-3 py-2.5">{f.time}</td>
                      <td className="px-3 py-2.5">
                        <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${f.type === "deposit" ? "bg-emerald-500/10 text-emerald-600" : "bg-red-500/10 text-red-600"}`}>
                          {f.type === "deposit" ? "Deposit" : "Withdrawal"}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-right font-semibold" style={{ color: f.type === "deposit" ? GREEN : RED }}>
                        {f.type === "deposit" ? "+" : "-"}{money(f.amount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
        )}

        <div className="pb-2 text-center text-[11px] text-muted">
          Source: Delta Exchange wallet ledger — cashflow + settlement + funding = PnL, commission = charges (broker fee + GST shown separately). Amounts in {sym}.
        </div>
      </div>
      </div>
    </>
  );
}

// 3D pie: SVG ellipse top faces + extruded front wall, hover lifts a slice
function Pie3D({ labels, values, colors, money }: { labels: string[]; values: number[]; colors: string[]; money: (v: number, d?: number) => string }) {
  const [hover, setHover] = useState<number | null>(null);
  const cx = 210, cy = 150, rx = 160, ry = 84, depth = 30;
  // a pie can't draw a negative slice: losing weekdays get a thin sliver, the legend shows the real value
  const sizes = values.map((v) => (v > 0 ? v : 0));
  const sum = sizes.reduce((a, b) => a + b, 0);
  const floor = sum > 0 ? sum * 0.012 : 1;
  const eff = sizes.map((v) => (v > 0 ? v : floor));
  const total = eff.reduce((a, b) => a + b, 0);
  const pt = (a: number, dy = 0): [number, number] => [cx + rx * Math.cos(a), cy + ry * Math.sin(a) + dy];
  const f = (n: number) => n.toFixed(2);
  let acc = -Math.PI / 2;
  const slices = eff.map((v, i) => {
    const a0 = acc, a1 = acc + (v / total) * Math.PI * 2;
    acc = a1;
    return { i, a0, a1, mid: (a0 + a1) / 2 };
  });
  const norm = (a: number) => ((a % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
  // front-facing part of a slice's rim: angles in (0, π) → sin > 0 (SVG y points down)
  const wallPath = (a0: number, a1: number) => {
    const segs: [number, number][] = [];
    const n0 = norm(a0), span = a1 - a0;
    const end = n0 + span;
    // intersect [n0, end] with [0, π] and [2π, 3π]
    for (const [lo, hi] of [[0, Math.PI], [Math.PI * 2, Math.PI * 3]]) {
      const s0 = Math.max(n0, lo), s1 = Math.min(end, hi);
      if (s1 - s0 > 1e-6) segs.push([s0, s1]);
    }
    return segs.map(([s0, s1]) => {
      const [x0, y0] = pt(s0), [x1, y1] = pt(s1);
      const large = s1 - s0 > Math.PI ? 1 : 0;
      return `M${f(x0)},${f(y0)} A${rx},${ry} 0 ${large} 1 ${f(x1)},${f(y1)} L${f(x1)},${f(y1 + depth)} A${rx},${ry} 0 ${large} 0 ${f(x0)},${f(y0 + depth)} Z`;
    }).join(" ");
  };
  const top = (a0: number, a1: number) => {
    const [x0, y0] = pt(a0), [x1, y1] = pt(a1);
    const large = a1 - a0 > Math.PI ? 1 : 0;
    if (a1 - a0 >= Math.PI * 2 - 1e-6) return `M${cx - rx},${cy} A${rx},${ry} 0 1 1 ${cx + rx},${cy} A${rx},${ry} 0 1 1 ${cx - rx},${cy} Z`;
    return `M${cx},${cy} L${f(x0)},${f(y0)} A${rx},${ry} 0 ${large} 1 ${f(x1)},${f(y1)} Z`;
  };
  const active = hover != null ? hover : null;
  return (
    <div className="flex flex-col items-center gap-3 sm:flex-row sm:items-center">
      <svg viewBox={`0 0 ${cx * 2} ${cy + ry + depth + 24}`} className="w-full max-w-[420px] shrink-0" role="img" aria-label="Weekday PnL 3D pie">
        <defs>
          <radialGradient id="pie3dShine" cx="35%" cy="25%" r="85%">
            <stop offset="0%" stopColor="#fff" stopOpacity="0.38" />
            <stop offset="60%" stopColor="#fff" stopOpacity="0.04" />
            <stop offset="100%" stopColor="#000" stopOpacity="0.14" />
          </radialGradient>
          <filter id="pie3dShadow" x="-20%" y="-20%" width="140%" height="160%"><feGaussianBlur stdDeviation="9" /></filter>
        </defs>
        <ellipse cx={cx} cy={cy + depth + 10} rx={rx * 0.96} ry={ry * 0.8} fill="#000" opacity="0.28" filter="url(#pie3dShadow)" />
        {slices.map((s) => {
          const lift = active === s.i ? -9 : 0;
          const dx = active === s.i ? Math.cos(s.mid) * 6 : 0;
          const dy = active === s.i ? Math.sin(s.mid) * 3 + lift : 0;
          return (
            <g key={s.i} style={{ transform: `translate(${dx}px, ${dy}px)`, transition: "transform .25s cubic-bezier(.22,1,.36,1)", cursor: "pointer" }}
              onMouseEnter={() => setHover(s.i)} onMouseLeave={() => setHover(null)}>
              <path d={wallPath(s.a0, s.a1)} fill={colors[s.i % colors.length]} style={{ filter: "brightness(0.68)" }} />
              <path d={top(s.a0, s.a1)} fill={colors[s.i % colors.length]} stroke="var(--nx-card)" strokeWidth="1.5" strokeLinejoin="round" />
              <path d={top(s.a0, s.a1)} fill="url(#pie3dShine)" pointerEvents="none" />
              {eff[s.i] / total > 0.07 && (() => {
                const lx = cx + rx * 0.62 * Math.cos(s.mid), ly = cy + ry * 0.62 * Math.sin(s.mid);
                return <text x={lx} y={ly + 4} textAnchor="middle" fontSize="12" fontWeight="700" fill="#fff" pointerEvents="none">{values[s.i] > 0 ? `${((eff[s.i] / total) * 100).toFixed(0)}%` : ""}</text>;
              })()}
            </g>
          );
        })}
      </svg>
      <div className="grid w-full gap-1.5 text-[13px]">
        {labels.map((l, i) => (
          <div key={l} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}
            className={`flex items-center justify-between gap-3 rounded-lg px-2.5 py-1 transition-colors ${hover === i ? "bg-surface-alt" : ""}`}>
            <span className="flex items-center gap-2 text-body"><span className="h-2.5 w-2.5 rounded-full" style={{ background: colors[i % colors.length] }} />{l}</span>
            <span className="font-semibold tabular-nums" style={{ color: pnlColor(values[i]) }}>{money(values[i])}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function Toggle({ options, value, onChange }: { options: [string, string][]; value: string; onChange: (v: string) => void }) {
  return (
    <div className="inline-flex overflow-hidden rounded-full border border-border">
      {options.map(([v, label]) => (
        <button
          key={v}
          type="button"
          onClick={() => onChange(v)}
          className={`px-3 py-1 font-semibold transition-colors ${value === v ? "bg-primary text-white" : "bg-card text-body hover:text-primary"}`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

function Info({ label, value, tone }: { label: string; value: string; tone?: "success" | "danger" }) {
  const color = tone === "success" ? GREEN : tone === "danger" ? RED : undefined;
  return (
    <div className="flex items-start justify-between gap-2 border-b border-dashed border-border py-2 text-left text-[13px] last:border-0">
      <span className="text-body">{label}</span> <span className="text-right font-semibold tabular-nums text-heading" style={color ? { color } : undefined}>{value}</span>
    </div>
  );
}

function dayAside(iso: string) {
  if (!iso) return <span className="text-[12px] text-muted">No data yet</span>;
  const d = parseDate(iso);
  return (
    <>
      <div className="text-[13px] font-semibold text-heading">{d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })}</div>
      <div className="text-[11.5px] font-medium text-muted">{d.toLocaleDateString("en-US", { weekday: "long" })}</div>
    </>
  );
}

function Kpi({ icon, label, hint, sub, tone, bar, aside, children }: { aside?: React.ReactNode; icon?: string; label: string; hint?: string; sub?: string; tone?: "success" | "danger"; bar?: number; children: React.ReactNode }) {
  const color = tone === "success" ? GREEN : tone === "danger" ? RED : undefined;
  return (
    <div title={hint} className="nx-stat-card relative flex items-center gap-3 overflow-hidden rounded-2xl border border-border bg-card px-4 py-3.5 shadow-theme-xs">
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-[20px]" style={{ background: (color ?? "#0e9bb0") + "1a" }}>{icon}</span>
      <div className="min-w-0">
        <div className="truncate text-[11.5px] font-semibold uppercase tracking-[0.06em] text-muted">{label}</div>
        <div className="flex flex-wrap items-baseline gap-x-2">
          <span className="font-heading text-[1.1rem] font-bold leading-tight tabular-nums text-heading" style={color ? { color } : undefined}>{children}</span>
          {sub && <span className="text-[12px] font-semibold tabular-nums" style={color ? { color } : undefined}>{sub}</span>}
        </div>
      </div>
      {aside && <div className="ml-auto shrink-0 pl-2 text-right">{aside}</div>}
      {bar !== undefined && (
        <span className="absolute inset-x-0 bottom-0 h-[3px] bg-border">
          <span className="block h-full rounded-r-full" style={{ width: `${Math.min(Math.max(bar, 0), 100)}%`, background: color ?? "#0e9bb0" }} />
        </span>
      )}
    </div>
  );
}

function PeakCard({ className = "", gainPct = null, peak, peakDate, current, dd, ddPct, money }: { className?: string; gainPct?: number | null; peak: number; peakDate: string; current: number; dd: number; ddPct: number; money: (v: number, d?: number) => string }) {
  const atPeak = dd <= 0;
  const curPct = peak > 0 ? Math.min(Math.max((current / peak) * 100, 0), 100) : 0;
  return (
    <div title={`Current capital is ${curPct.toFixed(1)}% of peak`} className={`nx-stat-card relative flex items-center gap-3 overflow-hidden rounded-2xl border border-border bg-card px-4 pb-4 pt-3.5 shadow-theme-xs ${className}`}>
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-[20px]">⛰️</span>
      <div className="min-w-0">
        <div className="truncate text-[11.5px] font-semibold uppercase tracking-[0.06em] text-muted">Peak capital{peakDate ? ` · ${peakDate}` : ""}</div>
        <div className="flex items-baseline gap-2">
          <span className="font-heading text-[1.1rem] font-bold leading-tight tabular-nums" style={{ color: GREEN }}>{money(peak, 0)}</span>
          {gainPct != null && <span className="text-[12px] font-semibold tabular-nums" style={{ color: gainPct >= 0 ? GREEN : RED }}>{gainPct >= 0 ? "+" : ""}{gainPct.toFixed(2)}%</span>}
        </div>
      </div>
      <div className="ml-auto shrink-0 pl-2 text-right">
        {peak > 0 ? (atPeak ? (
          <div className="text-[12px] font-semibold" style={{ color: GREEN }}>At peak ✓</div>
        ) : (
          <>
            <div className="text-[12px] font-medium text-muted">Below peak</div>
            <div className="whitespace-nowrap text-[16px] font-bold tabular-nums" style={{ color: RED }}>-{money(dd)} <span className="text-[12.5px] font-semibold">(-{ddPct.toFixed(2)}%)</span></div>
          </>
        )) : <div className="text-[12px] text-muted">No data yet</div>}
      </div>
      <span className="absolute inset-x-0 bottom-0 flex h-[4px] bg-border">
        <span className="h-full" style={{ width: `${curPct}%`, background: GREEN }} />
        {!atPeak && <span className="h-full" style={{ width: `${100 - curPct}%`, background: RED + "88" }} />}
      </span>
    </div>
  );
}

function StatGroup({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="nx-stat-card rounded-xl border border-border bg-card px-4 pb-1 pt-3 shadow-theme-xs">
      <div className="mb-1 text-[11.5px] font-semibold uppercase tracking-[0.06em] text-muted">{title}</div>
      {children}
    </div>
  );
}

function TargetCard({ title, percent, children }: { title: string; percent: number; corner: number; children: React.ReactNode }) {
  return (
    <div className="nx-stat-card relative min-w-[12rem] overflow-hidden rounded-xl border border-border bg-card shadow-[0_1px_2px_rgba(16,24,40,0.05)]">
      {/* card header, like the popup headers: teal line on top, icon, label + month */}
      <div className="relative border-b border-border px-5 pb-3 pt-4">
        <span aria-hidden className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-primary via-[#4cc3d6] to-accent" />
        <div className="flex items-center gap-2.5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4"><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M16 3v4M8 3v4M3 10h18" /></svg>
          </span>
          <div className="min-w-0">
            <div className="text-[10px] font-bold uppercase tracking-[0.14em] text-primary">Month</div>
            <h6 className="font-heading text-[15px] font-bold leading-tight text-heading">{title}</h6>
          </div>
        </div>
      </div>
      <div className="relative p-5">
        <ProgressBar percent={percent} label={`${percent.toFixed(2)}%`} negative={percent < 0} />
        {children}
      </div>
    </div>
  );
}

// Date filter: quick ranges always visible (applied on click) + a calendar button that opens a
// From / To picker (applied on Submit). One choice at a time; it drives the whole page.
const QUICK_RANGES: [string, string][] = [["All", "All"], ["Last7Days", "7 days"], ["Last30Days", "30 days"], ["Last60Days", "60 days"], ["Last365Days", "365 days"]];
function DateFilter({ period, customRange, open, onOpenChange, onApply }: {
  period: string; customRange: [string, string] | null;
  open: boolean; onOpenChange: (v: boolean) => void; onApply: (period: string, custom: [string, string] | null) => void;
}) {
  const [from, setFrom] = useState(customRange?.[0] ?? "");
  const [to, setTo] = useState(customRange?.[1] ?? "");
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    setFrom(customRange?.[0] ?? ""); setTo(customRange?.[1] ?? "");
    const onDown = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) onOpenChange(false); };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const custom = period === "Custom" && customRange;
  const valid = !!from && !!to && from <= to;
  const short = (iso: string) => { const [y, m, d] = iso.split("-"); return `${d} ${MONTHS[Number(m) - 1]} ${y.slice(2)}`; };
  return (
    <div ref={ref} className="relative flex items-center gap-2">
      <div className="flex rounded-full border border-border bg-surface-alt p-0.5">
        {QUICK_RANGES.map(([k, t]) => (
          <button key={k} type="button" onClick={() => { onApply(k, null); onOpenChange(false); }}
            className={`h-8 rounded-full px-3.5 text-[12.5px] font-semibold transition-colors duration-300 ${period === k ? "bg-primary text-white shadow-sm" : "text-body hover:text-primary"}`}>
            {t}
          </button>
        ))}
      </div>
      <button type="button" onClick={() => onOpenChange(!open)} title="Pick a date range"
        className={`flex h-9 items-center gap-2 rounded-full border px-3 text-[12.5px] font-semibold transition-colors ${custom ? "border-primary bg-primary text-white" : "border-border bg-card text-heading hover:border-primary hover:text-primary"}`}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4"><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M16 3v4M8 3v4M3 10h18" /></svg>
        {custom && <span>{short(customRange[0])} → {short(customRange[1])}</span>}
      </button>
      {open && (
        <div className="topmenu-card desktop-submenu-pop absolute left-0 top-full z-30 mt-2 w-[320px] p-4">
          <p className="mb-2.5 text-[11px] font-bold uppercase tracking-[0.12em] text-muted">Custom range</p>
          <div className="grid grid-cols-2 gap-2">
            {([["From", from, setFrom], ["To", to, setTo]] as [string, string, (v: string) => void][]).map(([l, v, set]) => (
              <label key={l} className="text-[11.5px] font-semibold text-body">{l}
                <DateInput value={v} max={l === "From" ? to || undefined : undefined} min={l === "To" ? from || undefined : undefined}
                  onChange={set}
                  className="mt-1 h-9 w-full rounded-lg border border-border bg-card px-2 text-[13px] text-heading focus:border-primary focus:outline-none" />
              </label>
            ))}
          </div>
          {(from || to) && !valid && <p className="mt-1.5 text-[11.5px] text-red-500">Pick both dates, with From on or before To.</p>}
          <div className="mt-4 flex justify-end gap-2 border-t border-border pt-3">
            <button type="button" onClick={() => onOpenChange(false)} className="nx-btn nx-btn-outline h-9 px-4 text-[13px]">Cancel</button>
            <button type="button" disabled={!valid} onClick={() => { onApply("Custom", [from, to]); onOpenChange(false); }}
              className="nx-btn nx-btn-primary h-9 px-5 text-[13px]">Submit</button>
          </div>
        </div>
      )}
    </div>
  );
}

function Empty() {
  return <div className="py-10 text-center text-sm text-muted">No trading days in this period.</div>;
}

type BreakupRows = Record<string, Record<string, { pnl: number; charges: number }>>;
// Hover card for a breakup cell — same look & behaviour as the scanner backtest page's MonthTip: card
// opens above (below when short of room), small grace period so the pointer can move onto it, and the
// hovered value bounces. Portalled so the table's scroll box can't clip it.
const BREAKUP_TIP_STYLES = `
@keyframes pnl-bounce {
  0% { transform: translateY(0) scale(1); }
  30% { transform: translateY(-5px) scale(1.07); }
  55% { transform: translateY(0) scale(1); }
  72% { transform: translateY(-2px) scale(1.02); }
  86% { transform: translateY(0) scale(1); }
  94% { transform: translateY(-0.5px); }
  100% { transform: translateY(0) scale(1); }
}
.pnl-bounce { display: inline-flex; transform-origin: center bottom; }
.pnl-tip-trigger:hover .pnl-bounce, .pnl-tip-trigger:focus-visible .pnl-bounce { animation: pnl-bounce .9s cubic-bezier(.33, .9, .45, 1) .1s both; }
@media (prefers-reduced-motion: reduce) { .pnl-tip-trigger:hover .pnl-bounce, .pnl-tip-trigger:focus-visible .pnl-bounce { animation: none; } }
`;

function BreakupTip({ label, headline, lines, block, children }: {
  block?: boolean; label: string; headline?: { text: string; color?: string };
  lines: { k: string; v: string; color?: string; bold?: boolean }[]; children: ReactNode;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const hideTimer = useRef<number | null>(null);
  const [pos, setPos] = useState<{ left: number; top: number; below: boolean } | null>(null);
  const cancelHide = () => {
    if (hideTimer.current !== null) { window.clearTimeout(hideTimer.current); hideTimer.current = null; }
  };
  const show = () => {
    cancelHide();
    const r = ref.current?.getBoundingClientRect();
    if (!r) return;
    const below = r.top < 190; // not enough room above: open below the value
    const left = Math.min(Math.max(r.left + r.width / 2, 145), window.innerWidth - 145);
    setPos({ left, top: below ? r.bottom + 6 : r.top - 6, below });
  };
  const scheduleHide = () => { cancelHide(); hideTimer.current = window.setTimeout(() => setPos(null), 160); };
  useEffect(() => () => cancelHide(), []);
  return (
    <span ref={ref} tabIndex={0} onMouseEnter={show} onMouseLeave={scheduleHide} onFocus={show} onBlur={scheduleHide}
      className={`pnl-tip-trigger ${block ? "block w-full" : "inline-block"} rounded outline-none focus-visible:ring-2 focus-visible:ring-primary/40`}>
      {children}
      {pos && createPortal(
        <div role="tooltip" onMouseEnter={cancelHide} onMouseLeave={scheduleHide}
          className="fixed z-[70] w-[270px] rounded-xl border border-border bg-card p-3 text-left shadow-[0_18px_40px_-16px_rgba(1,19,22,0.45)]"
          style={{ left: pos.left, top: pos.top, transform: `translate(-50%, ${pos.below ? "0" : "-100%"})` }}>
          <div className="mb-2 flex items-center justify-between border-b border-border pb-2">
            <span className="font-heading text-[13px] font-bold text-heading">{label}</span>
            {headline && <span className="font-heading text-[13px] font-bold tabular-nums" style={headline.color ? { color: headline.color } : undefined}>{headline.text}</span>}
          </div>
          <dl className="space-y-1.5 text-[12px] tabular-nums">
            {lines.map((l) => (
              <div key={l.k} className="flex items-center justify-between gap-4">
                <dt className="whitespace-nowrap text-muted">{l.k}</dt>
                <dd className={`whitespace-nowrap ${l.bold ? "font-bold" : "font-semibold"}`} style={l.color ? { color: l.color } : undefined}>{l.v}</dd>
              </div>
            ))}
          </dl>
        </div>,
        document.body,
      )}
    </span>
  );
}

// Year × (month | weekday) table in the scanner "Monthly Breakup" style: net value + % of capital in
// each cell, hover shows PnL, charges and net PnL.
function BreakupTable({ columns, rows, short, money, pct, noun }: {
  columns: string[]; rows: BreakupRows; short: (v: number) => string;
  money: (v: number, d?: number) => string; pct: (v: number) => number; noun: string;
}) {
  const years = Object.keys(rows).sort().reverse();
  if (years.length === 0) return <Empty />;
  const th = "border-b-2 border-border px-2.5 pb-2.5 pt-1 text-[11px] font-bold uppercase tracking-[0.08em] text-muted";
  const sign = (v: number) => (v > 0 ? "+" : "");
  const net = (c: { pnl: number; charges: number }) => c.pnl - c.charges;
  const cells = years.flatMap((y) => columns.map((c) => ({ y, c, cell: rows[y][c] })).filter((x) => x.cell && (x.cell.pnl !== 0 || x.cell.charges !== 0)));
  const best = cells.reduce<(typeof cells)[number] | null>((b, x) => (!b || net(x.cell) > net(b.cell) ? x : b), null);
  const worst = cells.reduce<(typeof cells)[number] | null>((w, x) => (!w || net(x.cell) < net(w.cell) ? x : w), null);
  const positive = cells.filter((x) => net(x.cell) > 0).length;
  const tipLines = (cell: { pnl: number; charges: number }) => {
    const n = net(cell);
    return [
      { k: "PnL", v: `${sign(cell.pnl)}${money(cell.pnl)}`, color: pnlColor(cell.pnl) },
      { k: "Charges", v: cell.charges ? `-${money(cell.charges)}` : money(0), color: cell.charges ? RED : undefined },
      { k: "Net PnL", v: `${sign(n)}${money(n)}`, color: pnlColor(n), bold: true },
    ];
  };
  return (
    <div>
      <style>{BREAKUP_TIP_STYLES}</style>
      <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[12.5px] text-muted">
        <span>Net PnL (after charges) and % of capital · hover a value for PnL, charges and net PnL</span>
        {best && <span className="border-l border-border pl-4">▲ Best <b className="text-heading">{best.c} {best.y}</b> <b className="tabular-nums" style={{ color: GREEN }}>{sign(net(best.cell))}{pct(net(best.cell)).toFixed(2)}%</b></span>}
        {worst && net(worst.cell) < 0 && <span className="border-l border-border pl-4">▼ Worst <b className="text-heading">{worst.c} {worst.y}</b> <b className="tabular-nums" style={{ color: RED }}>{pct(net(worst.cell)).toFixed(2)}%</b></span>}
        {cells.length > 0 && <span className="border-l border-border pl-4"><b className="tabular-nums text-heading">{positive}</b>/{cells.length} {noun} positive</span>}
      </div>
      <div className="overflow-x-auto [scrollbar-width:thin]">
        <table className={`w-full table-fixed border-separate border-spacing-0 text-[13px] ${columns.length > 7 ? "min-w-[1100px]" : "min-w-[720px]"}`}>
          <colgroup>
            <col style={{ width: 72 }} />
            {columns.map((c) => <col key={c} />)}
            <col style={{ width: 120 }} />
          </colgroup>
          <thead>
            <tr>
              <th className={`${th} text-left`}>Year</th>
              {columns.map((c) => <th key={c} className={`${th} text-center`}>{c}</th>)}
              <th className={`${th} text-right`}>Total</th>
            </tr>
          </thead>
          <tbody>
            {years.map((y) => {
              const total = rows[y]["Total"] ?? { pnl: 0, charges: 0 };
              const tn = net(total);
              return (
                <tr key={y}>
                  <td className="border-b border-border px-2.5 py-3 align-middle font-heading text-[15px] font-bold text-heading"><span className="border-l-2 border-primary pl-2">{y}</span></td>
                  {columns.map((c) => {
                    const cell = rows[y][c] ?? { pnl: 0, charges: 0 };
                    const on = cell.pnl !== 0 || cell.charges !== 0;
                    const n = net(cell);
                    return (
                      <td key={c} className="border-b border-border px-2 py-2.5 text-center align-middle">
                        {on ? (
                          <BreakupTip label={`${c} ${y}`} headline={{ text: `${sign(pct(n))}${pct(n).toFixed(2)}%`, color: pnlColor(n) }} lines={tipLines(cell)}>
                            <span className="pnl-bounce cursor-default flex-col items-center leading-tight" style={{ color: pnlColor(n) }}>
                              <span className="inline-flex items-center gap-0.5 font-heading text-[14px] font-bold tabular-nums underline decoration-dotted decoration-1 underline-offset-4"><span className="text-[9px] no-underline" aria-hidden="true">{n >= 0 ? "▲" : "▼"}</span>{short(Math.abs(n))}</span>
                              <span className="text-[11.5px] font-semibold tabular-nums">{sign(pct(n))}{pct(n).toFixed(2)}%</span>
                            </span>
                          </BreakupTip>
                        ) : (
                          <span className="font-heading text-[15px] font-semibold text-muted" aria-label="No trades">0</span>
                        )}
                      </td>
                    );
                  })}
                  <td className="border-b border-border px-2.5 py-2.5 text-right align-middle">
                    <BreakupTip label={`${y} total`} headline={{ text: `${sign(pct(tn))}${pct(tn).toFixed(2)}%`, color: pnlColor(tn) }} lines={tipLines(total)}>
                      <span className="pnl-bounce cursor-default flex-col items-end leading-tight" style={{ color: pnlColor(tn) }}>
                        <span className="font-heading text-[14.5px] font-extrabold tabular-nums">{sign(tn)}{short(tn)}</span>
                        <span className="text-[11.5px] font-semibold tabular-nums">{sign(pct(tn))}{pct(tn).toFixed(2)}%</span>
                      </span>
                    </BreakupTip>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// GitHub-style year grid — stands in for flat.php's Google Calendar chart
// (same red → grey → green colour axis from min loss to max profit).
type HeatmapProps = { year: number; entries: Map<string, Entry>; posMax: number; negMin: number; money: (v: number, d?: number) => string };
type HeatHover = { iso: string; x: number; y: number } | null;
function YearHeatmap(props: HeatmapProps) {
  const [hover, setHover] = useState<HeatHover>(null);
  return <YearHeatmapGrid {...props} hover={hover} setHover={setHover} />;
}
function YearHeatmapGrid({ year, entries, posMax, negMin, money, hover, setHover }: HeatmapProps & { hover: HeatHover; setHover: (h: HeatHover) => void }) {
  const cell = 12, gap = 3, monthGap = 26, left = 30, top = 20;
  const mix = (a: number[], b: number[], t: number) => `rgb(${a.map((x, i) => Math.round(x + (b[i] - x) * t)).join(",")})`;
  const color = (v: number | undefined) => {
    if (v === undefined) return "transparent";
    if (v >= 0) return mix([238, 238, 238], [46, 204, 113], posMax > 0 ? Math.min(v / posMax, 1) : 0);
    return mix([238, 238, 238], [231, 76, 60], negMin < 0 ? Math.min(v / negMin, 1) : 0);
  };
  const cells: React.ReactNode[] = [];
  const monthLabels: React.ReactNode[] = [];
  // Each month is its own block of week-columns (Sunday-first rows) with a
  // monthGap of empty space before the next month, so months don't run together.
  let x0 = left;
  for (let m = 0; m < 12; m++) {
    const first = new Date(year, m, 1);
    const days = new Date(year, m + 1, 0).getDate();
    const offset = first.getDay();
    const weeks = Math.ceil((days + offset) / 7);
    monthLabels.push(<text key={`m${m}`} x={x0} y={12} fontSize={8.5} fill="var(--nx-muted)">{MONTHS[m]}</text>);
    for (let dd = 1; dd <= days; dd++) {
      const idx = dd - 1 + offset;
      const col = Math.floor(idx / 7), row = idx % 7;
      const iso = toIso(new Date(year, m, dd));
      const v = entries.get(iso)?.value;
      cells.push(
        <rect key={iso} x={x0 + col * (cell + gap)} y={top + row * (cell + gap)} width={cell} height={cell} rx={1.5}
          fill={color(v)} stroke={hover?.iso === iso ? "var(--nx-primary)" : v === undefined ? "var(--nx-border)" : "none"}
          style={{ cursor: "pointer" }}
          onMouseEnter={(ev) => setHover({ iso, x: ev.clientX, y: ev.clientY })}
          onMouseMove={(ev) => setHover({ iso, x: ev.clientX, y: ev.clientY })}
          onMouseLeave={() => setHover(null)}
        />,
      );
    }
    x0 += weeks * (cell + gap) + monthGap;
  }
  const h = hover ? entries.get(hover.iso) : undefined;
  return (
    <div>
      <div className="mb-1 text-[13px] font-semibold text-heading">{year}</div>
      <svg viewBox={`0 0 ${x0 - monthGap} ${top + 7 * (cell + gap)}`} width="100%" style={{ display: "block", maxWidth: "100%", height: "auto" }}>
        {monthLabels}
        {["S", "M", "T", "W", "T", "F", "S"].map((l, r) => (
          <text key={r} x={10} y={top + r * (cell + gap) + 10.5} fontSize={7.5} fill="var(--nx-muted)">{l}</text>
        ))}
        {cells}
      </svg>
      {hover && (
        <div
          className="topmenu-card pointer-events-none fixed z-50 px-3.5 py-2.5 text-[12px]"
          style={{ left: hover.x + 12, top: hover.y + 12 }}
        >
          <div className="mb-1 font-semibold text-heading">
            {WEEKDAY_FULL[parseDate(hover.iso).getDay()]}, {hover.iso}
          </div>
          {h ? (
            <>
              <div>PnL: <span style={{ color: h.value < 0 ? RED : GREEN }}>{money(h.value)}</span></div>
              <div>Charges: <span style={{ color: RED }}>{money(h.charges)}</span></div>
              <div>Net: <span style={{ color: h.value - h.charges < 0 ? RED : GREEN }}>{money(h.value - h.charges)}</span></div>
            </>
          ) : (
            <div className="text-muted">No trades</div>
          )}
        </div>
      )}
    </div>
  );
}

// Month calendar: each day shows Day PnL, Charges, Net, Drawdown and Month-so-far, labelled.
// Crypto trades 7 days a week, so weekends are shown too (flat.php hid Sat/Sun for NSE).
function MonthCalendar({ year, month, onChange, years, values, charges, drawdowns, capital, money }: {
  year: number; month: number; onChange: (y: number, m: number) => void; years: number[];
  values: Map<string, number>; charges: Map<string, number>; drawdowns: Map<string, number>; capital: number; money: (v: number, d?: number) => string;
}) {
  const shift = (offset: number) => {
    let m = month + offset, y = year;
    if (m < 0) { m = 11; y -= 1; } else if (m > 11) { m = 0; y += 1; }
    onChange(y, m);
  };
  const firstDay = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const pct = (v: number) => (capital > 0 ? ` (${((v / capital) * 100).toFixed(2)}%)` : "");
  const signed = (v: number) => `${v > 0 ? "+" : ""}${money(v)}`;
  const todayIso = toIso(new Date());

  let running = 0, monthCharges = 0, winDays = 0, lossDays = 0;
  const cells: React.ReactNode[] = [];
  for (let i = 0; i < firstDay; i++) cells.push(<div key={`e${i}`} className="hidden md:block" />);
  for (let day = 1; day <= daysInMonth; day++) {
    const key = `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    const v = values.get(key);
    const c = charges.get(key) ?? 0;
    const dd = drawdowns.get(key) ?? 0;
    if (v != null) {
      running += v;
      monthCharges += c;
      if (v >= 0) winDays += 1; else lossDays += 1;
    }
    const weekday = WEEKDAYS[(new Date(year, month, day).getDay() + 6) % 7];
    const tone = v == null
      ? "border-border bg-surface-alt"
      : v >= 0
        ? "border-emerald-500/50 bg-emerald-500/10"
        : "border-red-500/50 bg-red-500/10";
    cells.push(
      <div key={key} className={`nx-cal-day ${v == null ? "" : v >= 0 ? "up" : "down"} flex min-h-[150px] flex-col overflow-hidden rounded-xl border text-[12px] ${tone} ${key === todayIso ? "ring-2 ring-primary" : ""}`}>
        {/* date header strip — centered, own background so it stands apart from the values */}
        <div
          className={`nx-cal-head py-1 text-center text-[14px] font-bold ${
            v == null
              ? "bg-surface-alt text-muted"
              : v >= 0
                ? "bg-emerald-500/20 text-emerald-600"
                : "bg-red-500/20 text-red-600"
          }`}
        >
          <span className="nx-cal-date inline-block">{day}</span>
          <span className="ml-1 text-[11px] font-normal md:hidden">{weekday}</span>
        </div>
        <div className="flex flex-1 flex-col p-2.5">
        {v == null ? (
          <div className="m-auto text-[11px] text-muted">No trades</div>
        ) : (
          <>
            <div className="mb-1 flex items-baseline justify-between gap-1 border-b border-body/10 pb-1">
              <span className="font-semibold text-muted">Net PnL</span>
              <span className="whitespace-nowrap text-right text-[14px] font-bold leading-tight" style={{ color: pnlColor(v - c) }}>
                {signed(v - c)}
                {pct(v - c) && <span className="ml-1 text-[10px] font-normal">{pct(v - c).trim()}</span>}
              </span>
            </div>
            <CalRow label="Day PnL" value={signed(v)} color={pnlColor(v)} pct={pct(v)} />
            <CalRow label="Charges" value={c > 0 ? `-${money(c)}` : money(0)} color={RED} pct={c > 0 ? pct(-c) : ""} />
            <CalRow label="Drawdown" value={dd < 0 ? money(dd) : "At peak"} color={dd < 0 ? RED : GREEN} pct={dd < 0 ? pct(dd) : ""} />
            <div className="mt-auto border-t border-body/10 pt-1">
              <CalRow label="Month so far" value={signed(running)} color={pnlColor(running)} pct={pct(running)} />
            </div>
          </>
        )}
        </div>
      </div>,
    );
  }
  const yearList = years.includes(year) ? years : [...years, year].sort();
  const monthNet = running - monthCharges;
  return (
    <div className="w-full">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button type="button" className="flex h-9 w-9 items-center justify-center rounded-full border border-border bg-card text-[16px] text-heading transition-colors hover:border-primary hover:bg-primary hover:text-white" onClick={() => shift(-1)}>&#8592;</button>
          <select value={month} onChange={(e) => onChange(year, Number(e.target.value))} className="rounded-xl border border-border bg-card px-2.5 py-1.5 text-[14px]">
            {MONTHS.map((m, i) => <option key={m} value={i}>{m}</option>)}
          </select>
          <select value={year} onChange={(e) => onChange(Number(e.target.value), month)} className="rounded-xl border border-border bg-card px-2.5 py-1.5 text-[14px]">
            {yearList.map((y) => <option key={y} value={y}>{y}</option>)}
          </select>
          <button type="button" className="flex h-9 w-9 items-center justify-center rounded-full border border-border bg-card text-[16px] text-heading transition-colors hover:border-primary hover:bg-primary hover:text-white" onClick={() => shift(1)}>&#8594;</button>
        </div>
        <div className="flex flex-wrap gap-2 text-[12px]">
          <SummaryChip label="Month PnL" value={`${signed(running)}${pct(running)}`} color={pnlColor(running)} />
          <SummaryChip label="Charges" value={monthCharges > 0 ? `-${money(monthCharges)}` : money(0)} color={RED} />
          <SummaryChip label="Net (after charges)" value={signed(monthNet)} color={pnlColor(monthNet)} />
          <SummaryChip label="Win / Loss days" value={`${winDays} / ${lossDays}`} />
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 md:grid-cols-7">
        {WEEKDAY_FULL.map((d) => (
          <div key={d} className="hidden py-1 text-center text-[12px] font-semibold text-body md:block">{d}</div>
        ))}
        {cells}
      </div>
      <div className="mt-3 text-[11px] text-muted">
        Net PnL = Day PnL − Charges · Day PnL = that day's profit/loss before charges · Charges = broker fee + GST ·
        Drawdown = how far total Net PnL (after charges) is below its highest point so far · Month so far = running total for this month (before charges)
      </div>
    </div>
  );
}
function CalRow({ label, value, color, pct }: { label: string; value: string; color?: string; pct?: string }) {
  return (
    <div className="flex items-center justify-between gap-1 leading-5">
      <span className="text-muted">{label}</span>
      <span className="whitespace-nowrap font-semibold" style={color ? { color } : undefined}>{value}{pct && <span className="ml-1 text-[10px] font-normal">{pct.trim()}</span>}</span>
    </div>
  );
}
function SummaryChip({ label, value, color, inline }: { label: string; value: string; color?: string; inline?: boolean }) {
  if (inline) {
    return (
      <div className="flex items-center gap-2 whitespace-nowrap rounded-xl border border-border bg-card px-3 py-1.5 transition-all duration-300 hover:-translate-y-0.5 hover:border-primary/40">
        <span className="text-[10.5px] uppercase tracking-wide text-muted">{label}</span>
        <span className="text-[13px] font-bold tabular-nums text-heading" style={color ? { color } : undefined}>{value}</span>
      </div>
    );
  }
  return (
    <div className="rounded-xl border border-border bg-card px-3.5 py-2 transition-all duration-300 hover:-translate-y-0.5 hover:border-primary/40">
      <div className="text-[10px] uppercase tracking-wide text-muted">{label}</div>
      <div className="text-[14px] font-bold text-heading" style={color ? { color } : undefined}>{value}</div>
    </div>
  );
}
