// DailyReportTable.tsx
// ────────────────────
// Strategy vs index table for the scanner backtest (Local Daily Report): Daily / Weekly / Monthly
// periods, sortable columns, profit / loss filter, page size and pagination. Text-only sign colours.
import { Fragment, useEffect, useMemo, useState, type ReactNode } from "react";
import {
  ArrowDown, ArrowUp, ArrowUpDown, ChevronDown, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, TableProperties,
} from "lucide-react";
import Select from "../form/Select";
import { ScannerSectionHead } from "./BacktestResultsOverview";
import { SCANNER_CARD_CLS } from "./styles";

export type DailyReportRow = {
  date: string;
  portfolio_value: number;
  daily_pnl: number;
  daily_roi: number;
  index_level: number;
  index_change: number;
  index_change_pct: number;
};

type SortKey = keyof DailyReportRow;
type Filter = "all" | "profit" | "loss";
type Period = "daily" | "weekly" | "monthly";
/** a report row for one period; `start` is the period's first trading day (weekly / monthly) */
type PeriodRow = DailyReportRow & { start?: string };

const PERIOD_WORD: Record<Period, { one: string; many: string; label: string }> = {
  daily: { one: "Daily", many: "days", label: "Daily" },
  weekly: { one: "Weekly", many: "weeks", label: "Weekly" },
  monthly: { one: "Monthly", many: "months", label: "Monthly" },
};

const pad2 = (n: number) => String(n).padStart(2, "0");
/** Monday of the date's week, as YYYY-MM-DD in local time */
const weekKey = (iso: string) => {
  const d = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
};

/** Roll daily rows up to weeks / months: each period closes on its last trading day, and its P&L and
 * index move are measured from the previous period's close (the first period from its own first day). */
function rollUp(rows: DailyReportRow[], period: Period): PeriodRow[] {
  if (period === "daily") return rows;
  const sorted = [...rows].sort((a, b) => a.date.localeCompare(b.date));
  const groups = new Map<string, DailyReportRow[]>();
  sorted.forEach((r) => {
    const key = period === "weekly" ? weekKey(r.date) : r.date.slice(0, 7);
    const g = groups.get(key);
    if (g) g.push(r);
    else groups.set(key, [r]);
  });
  const out: PeriodRow[] = [];
  let prevValue = sorted[0]?.portfolio_value ?? 0;
  let prevIndex = sorted[0]?.index_level ?? 0;
  groups.forEach((g) => {
    const first = g[0];
    const last = g[g.length - 1];
    const pnl = last.portfolio_value - prevValue;
    const idx = prevIndex > 0 && last.index_level > 0 ? last.index_level - prevIndex : 0;
    out.push({
      date: last.date,
      start: first.date,
      portfolio_value: last.portfolio_value,
      daily_pnl: parseFloat(pnl.toFixed(2)),
      daily_roi: prevValue > 0 ? parseFloat(((pnl / prevValue) * 100).toFixed(4)) : 0,
      index_level: last.index_level,
      index_change: parseFloat(idx.toFixed(2)),
      index_change_pct: prevIndex > 0 ? parseFloat(((idx / prevIndex) * 100).toFixed(4)) : 0,
    });
    prevValue = last.portfolio_value;
    if (last.index_level > 0) prevIndex = last.index_level;
  });
  return out;
}

const UP = "text-green-600 dark:text-green-400";
const DOWN = "text-red-500 dark:text-red-400";
const PAGE_SIZES = [10, 25, 50, 100];

const pctTxt = (v: number) => `${Math.abs(v).toFixed(2)}%`;
const points = (v: number) => v.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const niceDate = (iso: string) => {
  const d = new Date(`${iso}T00:00:00`);
  return Number.isNaN(d.getTime())
    ? iso
    : d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
};
const weekday = (iso: string) => {
  const d = new Date(`${iso}T00:00:00`);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString("en-GB", { weekday: "short" });
};

const monthKey = (iso: string) => iso.slice(0, 7);
const monthName = (key: string) => {
  const d = new Date(`${key}-01T00:00:00`);
  return Number.isNaN(d.getTime()) ? key : d.toLocaleDateString("en-GB", { month: "long", year: "numeric" });
};

/** Page numbers with ellipses: 1 … 4 5 [6] 7 8 … 20 */
function pageList(current: number, total: number): Array<number | "…"> {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i);
  const out: Array<number | "…"> = [0];
  const from = Math.max(1, current - 1);
  const to = Math.min(total - 2, current + 1);
  if (from > 1) out.push("…");
  for (let i = from; i <= to; i += 1) out.push(i);
  if (to < total - 2) out.push("…");
  out.push(total - 1);
  return out;
}

const columnsFor = (benchmark: string, period: Period): { key: SortKey; label: string; align: "left" | "right"; hint?: string }[] => [
  { key: "date", label: period === "daily" ? "Date" : period === "weekly" ? "Week" : "Month", align: "left" },
  { key: "portfolio_value", label: "Portfolio Value", align: "right", hint: period === "daily" ? undefined : "Value at the period's last trading day" },
  { key: "daily_pnl", label: `${PERIOD_WORD[period].one} P&L`, align: "right" },
  { key: "daily_roi", label: `${PERIOD_WORD[period].one} ROI`, align: "right" },
  { key: "index_level", label: benchmark, align: "right", hint: "Actual index close (points)" },
  { key: "index_change", label: `${benchmark} Change`, align: "right", hint: "Move from the previous period's close (points, %)" },
];

export default function DailyReportTable({ rows: dailyRows, title = "Local Daily Report", benchmark = "Nifty 500", symbol = "₹", hideIndex = false, caption, valueLabel = "Portfolio Value" }: {
  rows: DailyReportRow[];
  title?: string;
  benchmark?: string;
  /** currency symbol for the amount columns */
  symbol?: string;
  /** hide the index columns (reports with no benchmark) */
  hideIndex?: boolean;
  caption?: string;
  valueLabel?: string;
}) {
  const inr = (v: number, signed = false) =>
    `${signed && v > 0 ? "+" : v < 0 ? "−" : ""}${symbol}${Math.abs(v).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const [period, setPeriod] = useState<Period>("daily");
  const COLUMNS = useMemo(() => columnsFor(benchmark, period).map((c) => (c.key === "portfolio_value" ? { ...c, label: valueLabel } : c)).filter((c) => !(hideIndex && (c.key === "index_level" || c.key === "index_change"))), [benchmark, period, valueLabel, hideIndex]);
  const word = PERIOD_WORD[period].many;
  const rows = useMemo(() => rollUp(dailyRows, period), [dailyRows, period]);
  const [sort, setSort] = useState<{ key: SortKey; dir: "asc" | "desc" }>({ key: "date", dir: "desc" });
  const [filter, setFilter] = useState<Filter>("all");
  const [pageSize, setPageSize] = useState(25);
  const [page, setPage] = useState(0);

  // the first day has no previous close, so it carries no P&L — keep it out of up/down counts
  // (weekly / monthly periods are all measured, the first one from its own first day)
  const traded = useMemo(() => (period === "daily" ? rows.slice(1) : rows), [rows, period]);
  const upDays = traded.filter((r) => r.daily_pnl > 0).length;
  const downDays = traded.filter((r) => r.daily_pnl < 0).length;
  const best = traded.reduce<PeriodRow | null>((b, r) => (!b || r.daily_roi > b.daily_roi ? r : b), null);
  const worst = traded.reduce<PeriodRow | null>((w, r) => (!w || r.daily_roi < w.daily_roi ? r : w), null);

  const visible = useMemo(() => {
    const filtered = rows.filter((r) => (filter === "profit" ? r.daily_pnl > 0 : filter === "loss" ? r.daily_pnl < 0 : true));
    const dir = sort.dir === "asc" ? 1 : -1;
    return [...filtered].sort((a, b) => {
      const x = a[sort.key];
      const y = b[sort.key];
      return (typeof x === "string" ? String(x).localeCompare(String(y)) : Number(x) - Number(y)) * dir;
    });
  }, [rows, filter, sort]);

  const pages = Math.max(1, Math.ceil(visible.length / pageSize));
  useEffect(() => setPage(0), [filter, sort, pageSize, rows]);
  // a period's label: "08 Dec 2026", "01 Dec – 05 Dec 2026" or "Dec 2026"
  const periodLabel = (r: PeriodRow) => {
    if (period === "monthly") {
      const d = new Date(`${r.date}T00:00:00`);
      return Number.isNaN(d.getTime()) ? r.date : d.toLocaleDateString("en-GB", { month: "short", year: "numeric" });
    }
    if (period === "weekly" && r.start && r.start !== r.date) {
      const a = new Date(`${r.start}T00:00:00`);
      return `${a.toLocaleDateString("en-GB", { day: "2-digit", month: "short" })} – ${niceDate(r.date)}`;
    }
    return niceDate(r.date);
  };
  const current = Math.min(page, pages - 1);
  const slice = visible.slice(current * pageSize, current * pageSize + pageSize);

  // Daily / Weekly rows sorted by date are shown as a tree under their month (a week belongs to the
  // month its last trading day falls in). The month row carries the month's own figures, the same
  // numbers as the Monthly tab.
  const grouped = period !== "monthly" && sort.key === "date";
  const monthTotals = useMemo(() => {
    const m = new Map<string, PeriodRow>();
    rollUp(dailyRows, "monthly").forEach((r) => m.set(monthKey(r.date), r));
    return m;
  }, [dailyRows]);
  const monthCounts = useMemo(() => {
    const m = new Map<string, number>();
    visible.forEach((r) => m.set(monthKey(r.date), (m.get(monthKey(r.date)) ?? 0) + 1));
    return m;
  }, [visible]);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const toggleMonth = (key: string) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  const allKeys = useMemo(() => Array.from(monthCounts.keys()), [monthCounts]);
  const allCollapsed = allKeys.length > 0 && allKeys.every((k) => collapsed.has(k));

  const toggleSort = (key: SortKey) =>
    setSort((s) => (s.key === key ? { key, dir: s.dir === "asc" ? "desc" : "asc" } : { key, dir: "desc" }));

  // column titles: solid primary bar with white text, so they never read like the light-teal month rows
  const th =
    "bg-primary px-3 py-2 align-middle text-[12.5px] font-bold uppercase leading-5 tracking-[0.06em] text-white first:rounded-l-lg last:rounded-r-lg dark:bg-primary/85";
  const pageBtn = "inline-flex h-8 min-w-8 items-center justify-center rounded-lg px-2 text-[12.5px] font-semibold transition disabled:cursor-not-allowed disabled:opacity-40";

  const filterBtn = (value: Filter, label: ReactNode) => (
    <button
      type="button"
      role="tab"
      aria-selected={filter === value}
      onClick={() => setFilter(value)}
      className={`rounded-md px-3 py-1.5 text-[12.5px] font-semibold transition ${
        filter === value ? "bg-card text-primary shadow-[0_1px_2px_rgba(16,24,40,0.08)]" : "text-muted hover:text-heading"
      }`}
    >
      {label}
    </button>
  );
  const periodBtn = (value: Period) => (
    <button
      key={value}
      type="button"
      role="tab"
      aria-selected={period === value}
      onClick={() => setPeriod(value)}
      className={`rounded-md px-3.5 py-1.5 text-[12.5px] font-semibold transition ${
        period === value ? "bg-primary text-white shadow-[0_6px_14px_-8px_rgb(var(--nx-primary-rgb)/0.9)]" : "text-muted hover:text-heading"
      }`}
    >
      {PERIOD_WORD[value].label}
    </button>
  );

  return (
    <div className={SCANNER_CARD_CLS}>
      <ScannerSectionHead
        icon={<TableProperties className="size-[18px]" aria-hidden="true" />}
        title={title}
        caption={`${period === "daily" ? "Day-by-day" : period === "weekly" ? "Week-by-week" : "Month-by-month"} ${caption ?? `strategy vs ${benchmark}`} · ${traded.length} ${period === "daily" ? "trading days" : word}`}
        right={
          traded.length ? (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12.5px] text-muted">
              <span><b className={`font-heading tabular-nums ${UP}`}>▲ {upDays}</b> up {word}</span>
              <span><b className={`font-heading tabular-nums ${DOWN}`}>▼ {downDays}</b> down {word}</span>
              {best ? (
                <span className="border-l border-border pl-4">
                  Best <b className="font-semibold text-heading">{periodLabel(best)}</b>{" "}
                  <b className={`font-heading tabular-nums ${UP}`}>+{best.daily_roi.toFixed(2)}%</b>
                </span>
              ) : null}
              {worst ? (
                <span>
                  Worst <b className="font-semibold text-heading">{periodLabel(worst)}</b>{" "}
                  <b className={`font-heading tabular-nums ${DOWN}`}>{worst.daily_roi.toFixed(2)}%</b>
                </span>
              ) : null}
            </div>
          ) : null
        }
      />

      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex rounded-lg border border-border bg-surface p-0.5" role="tablist" aria-label="Report period">
            {(["daily", "weekly", "monthly"] as Period[]).map(periodBtn)}
          </div>
          <div className="inline-flex rounded-lg border border-border bg-surface p-0.5" role="tablist" aria-label={`Filter ${word}`}>
            {filterBtn("all", <>All <span className="text-muted">({rows.length})</span></>)}
            {filterBtn("profit", <>Profit {word} <span className="text-muted">({upDays})</span></>)}
            {filterBtn("loss", <>Loss {word} <span className="text-muted">({downDays})</span></>)}
          </div>
        </div>
        <div className="flex items-center gap-2 text-[12.5px] text-muted">
          {grouped ? (
            <button
              type="button"
              onClick={() => setCollapsed(allCollapsed ? new Set() : new Set(allKeys))}
              className="mr-2 inline-flex h-8 items-center gap-1.5 rounded-lg border border-border px-2.5 font-semibold text-body transition hover:border-primary/50 hover:text-primary"
            >
              <ChevronDown className={`size-3.5 transition-transform ${allCollapsed ? "-rotate-90" : ""}`} aria-hidden="true" />
              {allCollapsed ? "Expand all" : "Collapse all"}
            </button>
          ) : null}
          Rows per page
          <div className="w-[88px]">
            <Select
              className="h-8! min-h-8 rounded-lg! px-2.5! text-[12.5px] shadow-none!"
              menuClassName="p-1"
              optionClassName="rounded-md py-1.5"
              selectedOptionClassName="rounded-md py-1.5"
              options={PAGE_SIZES.map((n) => ({ value: String(n), label: String(n) }))}
              value={String(pageSize)}
              onChange={(v) => setPageSize(Number(v))}
            />
          </div>
        </div>
      </div>

      <div className="overflow-x-auto [scrollbar-width:thin]">
        <table className="w-full min-w-[860px] border-separate border-spacing-0 text-[13px]">
          <thead>
            <tr>
              {COLUMNS.map((c) => {
                const active = sort.key === c.key;
                const Icon = !active ? ArrowUpDown : sort.dir === "asc" ? ArrowUp : ArrowDown;
                return (
                  <th
                    key={c.key}
                    className={`${th} ${c.align === "right" ? "text-right" : "text-left"}`}
                    aria-sort={active ? (sort.dir === "asc" ? "ascending" : "descending") : "none"}
                  >
                    <button
                      type="button"
                      onClick={() => toggleSort(c.key)}
                      title={c.hint}
                      className={`inline-flex items-center gap-1.5 align-middle uppercase tracking-[0.06em] transition hover:text-white ${
                        active ? "text-white underline decoration-white/70 decoration-2 underline-offset-[3px]" : "text-white/85"
                      } ${c.align === "right" ? "flex-row-reverse" : ""}`}
                    >
                      {c.label}
                      <Icon className={`size-4 ${active ? "" : "opacity-60"}`} aria-hidden="true" />
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {slice.map((r, i) => {
              const key = monthKey(r.date);
              const startsGroup = grouped && (i === 0 || monthKey(slice[i - 1].date) !== key);
              const m = monthTotals.get(key);
              const open = !collapsed.has(key);
              const header = startsGroup ? (
                <tr
                  key={`m-${key}`}
                  onClick={() => toggleMonth(key)}
                  className="cursor-pointer bg-primary/[0.05] transition-colors hover:bg-primary/10 dark:bg-primary/[0.08] [&>td:first-child]:rounded-l-lg [&>td:last-child]:rounded-r-lg"
                >
                  <td className="border-b border-border/60 px-3 py-2.5">
                    <button type="button" aria-expanded={open} className="inline-flex items-center gap-2 text-left">
                      <ChevronDown className={`size-4 text-primary transition-transform ${open ? "" : "-rotate-90"}`} aria-hidden="true" />
                      <span className="font-heading text-[13.5px] font-bold text-heading">{monthName(key)}</span>
                      <span className="rounded-full bg-primary/12 px-2 py-px text-[11px] font-semibold text-primary">
                        {monthCounts.get(key) ?? 0} {word}
                      </span>
                    </button>
                  </td>
                  {m ? (
                    <>
                      <td className="border-b border-border/60 px-3 py-2.5 text-right font-semibold tabular-nums text-heading" title="Value at the month's last trading day">{inr(m.portfolio_value)}</td>
                      <td className={`border-b border-border/60 px-3 py-2.5 text-right font-bold tabular-nums ${m.daily_pnl > 0 ? UP : m.daily_pnl < 0 ? DOWN : "text-muted"}`} title="Month P&L (same as the Monthly tab)">
                        {m.daily_pnl === 0 ? "—" : inr(m.daily_pnl, true)}
                      </td>
                      <td className={`border-b border-border/60 px-3 py-2.5 text-right font-heading font-bold tabular-nums ${m.daily_roi > 0 ? UP : m.daily_roi < 0 ? DOWN : "text-muted"}`} title="Month ROI (same as the Monthly tab)">
                        {m.daily_roi === 0 ? "—" : <><span className="mr-0.5 text-[9px]" aria-hidden="true">{m.daily_roi > 0 ? "▲" : "▼"}</span>{pctTxt(m.daily_roi)}</>}
                      </td>
                      {!hideIndex && (
                        <>
                      <td className="border-b border-border/60 px-3 py-2.5 text-right font-semibold tabular-nums text-heading">{m.index_level > 0 ? points(m.index_level) : "—"}</td>
                      <td className={`border-b border-border/60 px-3 py-2.5 text-right tabular-nums ${m.index_change > 0 ? UP : m.index_change < 0 ? DOWN : "text-muted"}`}>
                        {m.index_change === 0 ? "—" : (
                          <>
                            <span className="font-bold">{m.index_change > 0 ? "+" : "−"}{points(Math.abs(m.index_change))}</span>
                            <span className="ml-1.5 text-[11.5px]">({m.index_change > 0 ? "+" : "−"}{Math.abs(m.index_change_pct).toFixed(2)}%)</span>
                          </>
                        )}
                      </td>
                        </>
                      )}
                    </>
                  ) : (
                    <td colSpan={COLUMNS.length - 1} className="border-b border-border/60" />
                  )}
                </tr>
              ) : null;
              if (grouped && !open) return header;
              return (
                <Fragment key={r.date}>
                  {header}
              <tr
                className={`transition-colors hover:bg-primary/[0.07] [&>td:first-child]:rounded-l-lg [&>td:last-child]:rounded-r-lg ${
                  i % 2 ? "bg-surface dark:bg-white/[0.03]" : "bg-card"
                }`}
              >
                <td className={`border-b border-border/60 py-2.5 pr-3 ${grouped ? "relative pl-10" : "pl-3"}`}>
                  {grouped ? (
                    <span className="pointer-events-none absolute inset-y-0 left-[22px] w-3" aria-hidden="true">
                      <span className="absolute inset-y-0 left-0 border-l border-primary/30" />
                      <span className="absolute left-0 top-1/2 w-3 border-t border-primary/30" />
                    </span>
                  ) : null}
                  <span className="font-semibold text-heading">{periodLabel(r)}</span>
                  {period === "daily" ? <span className="ml-2 text-[11.5px] text-muted">{weekday(r.date)}</span> : null}
                </td>
                <td className="border-b border-border/60 px-3 py-2.5 text-right font-medium tabular-nums text-heading">{inr(r.portfolio_value)}</td>
                <td className={`border-b border-border/60 px-3 py-2.5 text-right font-semibold tabular-nums ${r.daily_pnl > 0 ? UP : r.daily_pnl < 0 ? DOWN : "text-muted"}`}>
                  {r.daily_pnl === 0 ? "—" : inr(r.daily_pnl, true)}
                </td>
                <td className={`border-b border-border/60 px-3 py-2.5 text-right font-heading font-bold tabular-nums ${r.daily_roi > 0 ? UP : r.daily_roi < 0 ? DOWN : "text-muted"}`}>
                  {r.daily_roi === 0 ? "—" : <><span className="mr-0.5 text-[9px]" aria-hidden="true">{r.daily_roi > 0 ? "▲" : "▼"}</span>{pctTxt(r.daily_roi)}</>}
                </td>
                {!hideIndex && (
                  <>
                <td className="border-b border-border/60 px-3 py-2.5 text-right font-medium tabular-nums text-heading">
                  {r.index_level > 0 ? points(r.index_level) : "—"}
                </td>
                <td className={`border-b border-border/60 px-3 py-2.5 text-right tabular-nums ${r.index_change > 0 ? UP : r.index_change < 0 ? DOWN : "text-muted"}`}>
                  {r.index_change === 0 ? "—" : (
                    <>
                      <span className="font-semibold">{r.index_change > 0 ? "+" : "−"}{points(Math.abs(r.index_change))}</span>
                      <span className="ml-1.5 text-[11.5px]">({r.index_change > 0 ? "+" : "−"}{Math.abs(r.index_change_pct).toFixed(2)}%)</span>
                    </>
                  )}
                </td>
                  </>
                )}
              </tr>
                </Fragment>
              );
            })}
            {!slice.length ? (
              <tr>
                <td colSpan={COLUMNS.length} className="py-10 text-center text-[13px] text-muted">No {word} match this filter.</td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        <span className="text-[12.5px] text-muted">
          Showing <b className="text-heading">{visible.length ? current * pageSize + 1 : 0}</b>–<b className="text-heading">{Math.min((current + 1) * pageSize, visible.length)}</b> of{" "}
          <b className="text-heading">{visible.length}</b> {word}
        </span>
        <nav className="flex items-center gap-1" aria-label="Pagination">
          <button type="button" className={`${pageBtn} text-muted hover:bg-surface-alt hover:text-heading`} onClick={() => setPage(0)} disabled={current === 0} aria-label="First page">
            <ChevronsLeft className="size-4" />
          </button>
          <button type="button" className={`${pageBtn} text-muted hover:bg-surface-alt hover:text-heading`} onClick={() => setPage(current - 1)} disabled={current === 0} aria-label="Previous page">
            <ChevronLeft className="size-4" />
          </button>
          {pageList(current, pages).map((p, i) =>
            p === "…" ? (
              <span key={`gap-${i}`} className="px-1 text-muted">…</span>
            ) : (
              <button
                key={p}
                type="button"
                onClick={() => setPage(p)}
                aria-current={p === current ? "page" : undefined}
                className={`${pageBtn} ${p === current ? "bg-primary text-white shadow-[0_6px_14px_-8px_rgb(var(--nx-primary-rgb)/0.9)]" : "text-body hover:bg-surface-alt hover:text-heading"}`}
              >
                {p + 1}
              </button>
            ),
          )}
          <button type="button" className={`${pageBtn} text-muted hover:bg-surface-alt hover:text-heading`} onClick={() => setPage(current + 1)} disabled={current >= pages - 1} aria-label="Next page">
            <ChevronRight className="size-4" />
          </button>
          <button type="button" className={`${pageBtn} text-muted hover:bg-surface-alt hover:text-heading`} onClick={() => setPage(pages - 1)} disabled={current >= pages - 1} aria-label="Last page">
            <ChevronsRight className="size-4" />
          </button>
        </nav>
      </div>
    </div>
  );
}
