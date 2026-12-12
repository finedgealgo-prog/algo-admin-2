// BacktestResultsOverview.tsx
// ───────────────────────────
// Headline results of a scanner backtest (/scanner/run_backtest → metrics), styled like
// Crypto → Strategy Backtest: compact nx-stat-card KPIs, a section head, and the biggest winner /
// loser trades. Values are shown as the API sends them; only formatting and sign colours are added.
import type { ReactNode } from "react";
import {
  Activity, ArrowRight, BarChart3, CalendarRange, Download, Percent, PiggyBank, Scale, Target, TrendingDown,
  TrendingUp, Trophy, Wallet, Coins, type LucideIcon,
} from "lucide-react";
import { SCANNER_CARD_CLS } from "./styles";

type Metrics = Record<string, unknown>;

const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(String(v).replace(/[,%₹\s]/g, ""));
  return Number.isFinite(n) ? n : null;
};
const inr = (v: unknown, digits = 2) => {
  const n = num(v);
  return n === null ? "--" : `${n < 0 ? "-" : ""}₹${Math.abs(n).toLocaleString("en-IN", { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
};
const fixed = (v: unknown, digits = 2) => {
  const n = num(v);
  return n === null ? "--" : n.toLocaleString("en-IN", { maximumFractionDigits: digits });
};
const pct = (v: unknown, digits = 2, signed = false) => {
  const n = num(v);
  if (n === null) return "--";
  return `${signed && n > 0 ? "+" : ""}${n.toLocaleString("en-IN", { maximumFractionDigits: digits })}%`;
};
type Tone = "up" | "down" | "flat";
const toneOf = (v: unknown): Tone => {
  const n = num(v);
  return n === null || n === 0 ? "flat" : n > 0 ? "up" : "down";
};
const TONE_TEXT: Record<Tone, string> = {
  up: "text-green-600 dark:text-green-400",
  down: "text-red-500 dark:text-red-400",
  flat: "text-heading",
};

/** Same head as Crypto → Strategy Backtest's SectionHead. */
export function ScannerSectionHead({ icon, title, caption, right }: { icon: ReactNode; title: string; caption?: ReactNode; right?: ReactNode }) {
  return (
    <div className="nx-section-head mb-4 flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">{icon}</span>
        <div>
          <div className="font-heading text-[17px] font-bold text-heading">{title}</div>
          {caption ? <div className="text-[12px] text-muted">{caption}</div> : null}
        </div>
      </div>
      {right}
    </div>
  );
}

export type Kpi = { label: string; value: string; tone?: Tone; sub?: ReactNode; icon: LucideIcon; bar?: number | null; barClass?: string };

const TONE_CHIP: Record<Tone, string> = {
  up: "bg-green-500/12 text-green-600 dark:text-green-400",
  down: "bg-red-500/12 text-red-500 dark:text-red-400",
  flat: "bg-primary/12 text-primary",
};

/** Two-line KPI: label + icon, then value with an optional short note on the same line. Plain card
 * background; only the value's colour follows the sign. A bar (win rate, idle share) is a thin strip on the bottom edge. */
export function KpiCard({ k }: { k: Kpi }) {
  const tone = k.tone ?? "flat";
  const Icon = k.icon;
  return (
    <div className="nx-stat-card relative overflow-hidden rounded-xl border border-border bg-card px-4 py-3 shadow-[0_1px_2px_rgba(16,24,40,0.05)]">
      <div className="flex items-center justify-between gap-2">
        <div className="truncate text-[11.5px] font-semibold uppercase tracking-wide text-muted">{k.label}</div>
        <Icon className="size-[15px] shrink-0 text-muted" aria-hidden="true" />
      </div>
      <div className="mt-1 flex items-baseline justify-between gap-2">
        <span className={`font-heading text-[20px] font-bold leading-tight tabular-nums ${TONE_TEXT[tone]}`}>{k.value}</span>
        {k.sub ? <span className="truncate text-[11px] text-muted">{k.sub}</span> : null}
      </div>
      {k.bar !== undefined && k.bar !== null ? (
        <div className="absolute inset-x-0 bottom-0 h-[3px] bg-surface-alt" aria-hidden="true">
          <div className={`h-full ${k.barClass ?? "bg-primary"}`} style={{ width: `${Math.max(0, Math.min(100, k.bar))}%` }} />
        </div>
      ) : null}
    </div>
  );
}

function TradeCard({ kind, m }: { kind: "winner" | "loser"; m: Metrics }) {
  const up = kind === "winner";
  const p = `biggest_${kind}`;
  const tone = up ? TONE_TEXT.up : TONE_TEXT.down;
  const chip = up ? TONE_CHIP.up : TONE_CHIP.down;
  return (
    <div className="nx-stat-card relative overflow-hidden rounded-xl border border-border bg-card p-4 pl-5 shadow-[0_1px_2px_rgba(16,24,40,0.05)]">
      <span className={`absolute inset-y-0 left-0 w-1 ${up ? "bg-green-500" : "bg-red-500"}`} aria-hidden="true" />
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className={`flex size-8 items-center justify-center rounded-lg ${chip}`}>
            {up ? <Trophy className="size-4" aria-hidden="true" /> : <TrendingDown className="size-4" aria-hidden="true" />}
          </span>
          <div>
            <div className="text-[11.5px] font-semibold uppercase tracking-wide text-muted">Biggest {up ? "Winner" : "Loser"}</div>
            <div className="font-heading text-[15px] font-bold leading-tight text-heading">{String(m[`${p}_stock`] ?? "--")}</div>
          </div>
        </div>
        <span className={`rounded-full px-2.5 py-0.5 font-heading text-[13px] font-bold tabular-nums ${chip}`}>{pct(m[`${p}_roi_percent`], 2, true)}</span>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg bg-surface px-3 py-2">
        <div>
          <div className="text-[10.5px] uppercase tracking-wide text-muted">Buy</div>
          <div className="font-heading text-[14px] font-semibold tabular-nums text-heading">{inr(m[`${p}_holding_buy_price`])}</div>
        </div>
        <ArrowRight className={`size-3.5 ${tone}`} aria-hidden="true" />
        <div>
          <div className="text-[10.5px] uppercase tracking-wide text-muted">Sell</div>
          <div className={`font-heading text-[14px] font-semibold tabular-nums ${tone}`}>{inr(m[`${p}_holding_sell_price`])}</div>
        </div>
        <div className="ml-auto text-right">
          <div className="inline-flex items-center gap-1 text-[10.5px] uppercase tracking-wide text-muted">
            <CalendarRange className="size-3" aria-hidden="true" /> Held {String(m[`${p}_holding_days`] ?? "--")} days
          </div>
          <div className="text-[12.5px] tabular-nums text-body">{String(m[`${p}_holding_start_date`] ?? "--")} → {String(m[`${p}_holding_end_date`] ?? "--")}</div>
        </div>
      </div>
    </div>
  );
}

type Props = {
  metrics: Metrics;
  strategyName?: string;
  startDate?: string;
  endDate?: string;
  universes?: string[];
  maxDrawdownPct: number;
  maxDrawdownDate?: string;
  /** heading before the strategy name */
  title?: string;
  /** shows "Download Report" when given */
  onDownload?: () => void;
};

export default function BacktestResultsOverview({
  metrics: m, strategyName, startDate, endDate, universes = [], maxDrawdownPct, maxDrawdownDate, title = "Backtest Results", onDownload,
}: Props) {
  const invested = num(m.invested_capital);
  const current = num(m.final_capital);
  const idle = num(m.idle_cash);
  const pnl = invested !== null && current !== null ? current - invested : null;
  const idleShare = idle !== null && current ? (idle / current) * 100 : null;

  const winRate = num(m.win_rate_percent);
  const retDown = toneOf(m.total_return) === "down";
  const kpis: Kpi[] = [
    { label: "Total Return", icon: retDown ? TrendingDown : TrendingUp, value: pct(m.total_return, 2, true), tone: toneOf(m.total_return) },
    { label: "Net P&L", icon: Coins, value: pnl === null ? "--" : `${pnl > 0 ? "+" : ""}${inr(pnl)}`, tone: toneOf(pnl) },
    { label: "Current Capital", icon: Wallet, value: inr(m.final_capital) },
    { label: "CAGR", icon: Percent, value: pct(m.gagr, 2, true), tone: toneOf(m.gagr) },
    { label: "Max Drawdown", icon: TrendingDown, value: pct(-Math.abs(maxDrawdownPct)), tone: maxDrawdownPct ? "down" : "flat", sub: maxDrawdownDate || undefined },
    { label: "Win Rate", icon: Target, value: pct(m.win_rate_percent), bar: winRate, barClass: "bg-green-500" },
    { label: "Investment Capital", icon: PiggyBank, value: inr(m.invested_capital) },
    { label: "Idle Cash", icon: Wallet, value: inr(m.idle_cash), bar: idleShare, barClass: "bg-amber-500", sub: idleShare !== null ? <>{fixed(idleShare, 1)}% idle</> : undefined },
    { label: "Avg. Winners ROI", icon: TrendingUp, value: pct(m.avg_winners_roi_percent, 2, true), tone: toneOf(m.avg_winners_roi_percent) },
    { label: "Avg. Losers ROI", icon: TrendingDown, value: pct(m.avg_losers_roi_percent, 2, true), tone: toneOf(m.avg_losers_roi_percent) },
    { label: "Risk to Reward", icon: Scale, value: fixed(m.risk_reward, 3) },
    { label: "Avg. Trades / Year", icon: Activity, value: fixed(m.avg_trades_per_year, 2) },
  ];

  return (
    <section className="space-y-4">
      <div className={SCANNER_CARD_CLS}>
        <ScannerSectionHead
          icon={<BarChart3 className="size-[18px]" aria-hidden="true" />}
          title={`${title}${strategyName ? ` · ${strategyName}` : ""}`}
          caption={
            <span className="flex flex-wrap items-center gap-1.5">
              {startDate || endDate ? <span>{startDate || "--"} → {endDate || "--"}</span> : null}
              {universes.length ? <span className="text-muted">·</span> : null}
              {universes.slice(0, 3).map((u) => (
                <span key={u} className="rounded-full bg-primary/10 px-2 py-px text-[11px] font-medium text-primary">{u}</span>
              ))}
              {universes.length > 3 ? <span>+{universes.length - 3}</span> : null}
            </span>
          }
          right={onDownload ? (
            <button
              type="button"
              onClick={onDownload}
              className="inline-flex h-9 items-center gap-2 rounded-lg border border-primary bg-primary/10 px-3.5 text-[13px] font-semibold text-primary transition hover:bg-primary hover:text-white"
            >
              <Download className="size-4" aria-hidden="true" /> Download Report
            </button>
          ) : undefined}
        />
        <div className="nx-stagger grid gap-4 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-6">
          {kpis.map((k) => <KpiCard key={k.label} k={k} />)}
        </div>
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <TradeCard kind="winner" m={m} />
        <TradeCard kind="loser" m={m} />
      </div>
    </section>
  );
}
