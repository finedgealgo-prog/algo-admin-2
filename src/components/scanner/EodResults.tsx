// EodResults.tsx
// ──────────────
// "Score" results on the scanner backtest page, in the Nexora theme:
//   • Capital Summary   – how the capital is split across today's picks
//   • Investment Result – the stocks to buy today, with quantity, amount and share of capital
//   • Score Result      – every stock in the universe ranked by the scoring formula
// Tables share the look of the Local Daily Report (solid primary header, alternating rows, sorting,
// search, pagination).
import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  ArrowDown, ArrowUp, ArrowUpDown, Banknote, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, CircleDollarSign,
  AlertTriangle, Info, ListOrdered, PieChart, Rocket, Search, ShoppingCart, Wallet,
} from "lucide-react";
import Select from "../form/Select";
import { ScannerSectionHead } from "./BacktestResultsOverview";
import { SCANNER_CARD_CLS } from "./styles";

export type EodStock = {
  rank: number;
  universe: string;
  symbol: string;
  company_name?: string;
  sector: string;
  last_price: number;
  score: number;
  last_price_date?: string;
  perf_1M?: number;
  perf_3M?: number;
  perf_6M?: number;
  perf_1Y?: number;
  vol_3M?: number;
};
export type EodPick = EodStock & { qty: number; amount: number; Investment?: number };
export type EodSummary = { total_capital: number; used_capital: number; remaining_capital: number };

const UP = "text-green-600 dark:text-green-400";
const DOWN = "text-red-500 dark:text-red-400";
const PAGE_SIZES = [10, 15, 25, 50, 100];

const inr = (v: unknown, digits = 2) => {
  const x = Number(v);
  return Number.isFinite(x) ? `₹${x.toLocaleString("en-IN", { minimumFractionDigits: digits, maximumFractionDigits: digits })}` : "—";
};
const pct = (v: unknown, signed = true) => {
  const x = Number(v);
  if (v === undefined || v === null || !Number.isFinite(x)) return "—";
  return `${signed && x > 0 ? "+" : ""}${x.toFixed(2)}%`;
};
const tone = (v: unknown) => {
  const x = Number(v);
  return !Number.isFinite(x) || x === 0 ? "text-muted" : x > 0 ? UP : DOWN;
};
const niceDate = (iso?: string) => {
  if (!iso) return "";
  const d = new Date(`${iso.slice(0, 10)}T00:00:00`);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
};

// ── shared table ────────────────────────────────────────────────────────────
type Col<Row> = {
  key: string;
  label: string;
  hint?: string;
  align?: "left" | "right" | "center";
  sort?: (r: Row) => number | string;
  cell: (r: Row) => ReactNode;
};

function EodTable<Row extends { symbol: string; company_name?: string; sector: string; rank: number }>({
  rows, cols, toolbar, rowClass, emptyText,
}: {
  rows: Row[];
  cols: Col<Row>[];
  toolbar?: ReactNode;
  rowClass?: (r: Row) => string;
  emptyText: string;
}) {
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<{ key: string; dir: "asc" | "desc" }>({ key: "rank", dir: "asc" });
  const [pageSize, setPageSize] = useState(15);
  const [page, setPage] = useState(0);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = q ? rows.filter((r) => `${r.company_name ?? ""} ${r.symbol} ${r.sector}`.toLowerCase().includes(q)) : rows;
    const col = cols.find((c) => c.key === sort.key);
    if (!col?.sort) return list;
    const dir = sort.dir === "asc" ? 1 : -1;
    return [...list].sort((a, b) => {
      const x = col.sort!(a);
      const y = col.sort!(b);
      return (typeof x === "string" ? x.localeCompare(String(y)) : Number(x) - Number(y)) * dir;
    });
  }, [rows, query, sort, cols]);

  const pages = Math.max(1, Math.ceil(visible.length / pageSize));
  useEffect(() => setPage(0), [query, sort, pageSize, rows]);
  const current = Math.min(page, pages - 1);
  const slice = visible.slice(current * pageSize, current * pageSize + pageSize);
  const pageBtn = "inline-flex h-8 min-w-8 items-center justify-center rounded-lg px-2 text-[12.5px] font-semibold transition disabled:cursor-not-allowed disabled:opacity-40";
  const align = (a?: string) => (a === "right" ? "text-right" : a === "center" ? "text-center" : "text-left");

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <label className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden="true" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search stock or sector"
              className="h-9 w-[230px] rounded-lg border border-border bg-card pl-9 pr-3 text-[13px] text-heading outline-none transition placeholder:text-muted hover:border-primary/50 focus:border-primary focus:ring-4 focus:ring-primary/15"
            />
          </label>
          {toolbar}
        </div>
        <div className="flex items-center gap-2 text-[12.5px] text-muted">
          Rows per page
          <div className="w-[88px]">
            <Select
              className="h-8! min-h-8 rounded-lg! px-2.5! text-[12.5px] shadow-none!"
              menuClassName="p-1"
              optionClassName="rounded-md py-1.5"
              selectedOptionClassName="rounded-md py-1.5"
              options={PAGE_SIZES.map((x) => ({ value: String(x), label: String(x) }))}
              value={String(pageSize)}
              onChange={(v) => setPageSize(Number(v))}
            />
          </div>
        </div>
      </div>

      <div className="overflow-x-auto [scrollbar-width:thin]">
        <table className="w-full min-w-[900px] border-separate border-spacing-0 text-[13px]">
          <thead>
            <tr>
              {cols.map((c) => {
                const active = sort.key === c.key;
                const Icon = !active ? ArrowUpDown : sort.dir === "asc" ? ArrowUp : ArrowDown;
                return (
                  <th
                    key={c.key}
                    className={`bg-primary px-3 py-2 align-middle text-[12.5px] font-bold uppercase leading-5 tracking-[0.06em] text-white first:rounded-l-lg last:rounded-r-lg dark:bg-primary/85 ${align(c.align)}`}
                    aria-sort={active ? (sort.dir === "asc" ? "ascending" : "descending") : "none"}
                  >
                    {c.sort ? (
                      <button
                        type="button"
                        title={c.hint}
                        onClick={() => setSort((s) => (s.key === c.key ? { key: c.key, dir: s.dir === "asc" ? "desc" : "asc" } : { key: c.key, dir: c.key === "rank" ? "asc" : "desc" }))}
                        className={`inline-flex items-center gap-1.5 align-middle uppercase tracking-[0.06em] transition hover:text-white ${active ? "text-white underline decoration-white/70 decoration-2 underline-offset-[3px]" : "text-white/85"} ${c.align === "right" ? "flex-row-reverse" : ""}`}
                      >
                        {c.label}
                        <Icon className={`size-4 ${active ? "" : "opacity-60"}`} aria-hidden="true" />
                      </button>
                    ) : (
                      <span title={c.hint}>{c.label}</span>
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {slice.map((r, i) => (
              <tr
                key={`${r.symbol}-${r.rank}`}
                className={`transition-colors hover:bg-primary/[0.07] [&>td:first-child]:rounded-l-lg [&>td:last-child]:rounded-r-lg ${i % 2 ? "bg-surface dark:bg-white/[0.03]" : "bg-card"} ${rowClass?.(r) ?? ""}`}
              >
                {cols.map((c) => (
                  <td key={c.key} className={`border-b border-border/60 px-3 py-2.5 ${align(c.align)}`}>{c.cell(r)}</td>
                ))}
              </tr>
            ))}
            {!slice.length ? (
              <tr>
                <td colSpan={cols.length} className="py-10 text-center text-[13px] text-muted">{emptyText}</td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        <span className="text-[12.5px] text-muted">
          Showing <b className="text-heading">{visible.length ? current * pageSize + 1 : 0}</b>–<b className="text-heading">{Math.min((current + 1) * pageSize, visible.length)}</b> of{" "}
          <b className="text-heading">{visible.length}</b> stocks
        </span>
        <nav className="flex items-center gap-1" aria-label="Pagination">
          <button type="button" className={`${pageBtn} text-muted hover:bg-surface-alt hover:text-heading`} onClick={() => setPage(0)} disabled={current === 0} aria-label="First page"><ChevronsLeft className="size-4" /></button>
          <button type="button" className={`${pageBtn} text-muted hover:bg-surface-alt hover:text-heading`} onClick={() => setPage(current - 1)} disabled={current === 0} aria-label="Previous page"><ChevronLeft className="size-4" /></button>
          <span className="px-2 text-[12.5px] text-muted">Page <b className="text-heading">{current + 1}</b> of {pages}</span>
          <button type="button" className={`${pageBtn} text-muted hover:bg-surface-alt hover:text-heading`} onClick={() => setPage(current + 1)} disabled={current >= pages - 1} aria-label="Next page"><ChevronRight className="size-4" /></button>
          <button type="button" className={`${pageBtn} text-muted hover:bg-surface-alt hover:text-heading`} onClick={() => setPage(pages - 1)} disabled={current >= pages - 1} aria-label="Last page"><ChevronsRight className="size-4" /></button>
        </nav>
      </div>
    </>
  );
}

// ── cells ───────────────────────────────────────────────────────────────────
function RankBadge({ rank, inPortfolio }: { rank: number; inPortfolio?: boolean }) {
  return (
    <span
      className={`inline-flex size-7 items-center justify-center rounded-lg font-heading text-[12.5px] font-bold tabular-nums ${
        inPortfolio ? "bg-primary text-white shadow-[0_6px_14px_-8px_rgb(var(--nx-primary-rgb)/0.9)]" : "bg-surface-alt text-body"
      }`}
    >
      {rank}
    </span>
  );
}

/** the stock's name (the symbol is not shown); the sector has its own column */
function StockCell({ name, universe }: { name: string; universe?: string }) {
  return (
    <div className="min-w-0">
      <div className="font-heading text-[13.5px] font-bold text-heading">{name}</div>
      {universe ? <span className="mt-0.5 inline-block rounded bg-primary/10 px-1.5 py-px text-[10.5px] font-semibold text-primary">{universe}</span> : null}
    </div>
  );
}
const SECTOR_COL = <Row extends { sector: string }>(): Col<Row> => ({
  key: "sector", label: "Sector", sort: (r) => r.sector || "",
  cell: (r) => <span className="text-body">{r.sector || "—"}</span>,
});

/** Score on a 0–100% scale: the top-ranked stock's score = 100%, the rest in proportion to it.
 * (The raw formula score has no fixed range; it is shown on hover.) */
const scorePct = (score: number, max: number) => (max > 0 ? (score / max) * 100 : null);

function ScoreBar({ score, max }: { score: number; max: number }) {
  const p = scorePct(score, max);
  const w = p === null ? 0 : Math.max(3, Math.min(100, p));
  const color = p === null ? "bg-primary" : p >= 80 ? "bg-green-500" : p >= 60 ? "bg-primary" : "bg-amber-500";
  return (
    <div className="ml-auto flex w-[160px] items-center justify-end gap-2" title={`Raw score ${score.toFixed(6)}`}>
      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-alt" aria-hidden="true">
        <div className={`h-full rounded-full ${color}`} style={{ width: `${w}%` }} />
      </div>
      <span className="w-[54px] font-heading font-semibold tabular-nums text-heading">{p === null ? score.toFixed(4) : `${p.toFixed(1)}%`}</span>
    </div>
  );
}

// ── Capital Summary ─────────────────────────────────────────────────────────
export function EodCapitalSummary({ summary, picks, topN, reuseLeftoverCash }: {
  summary: EodSummary;
  picks: EodPick[];
  topN: number;
  reuseLeftoverCash: boolean;
}) {
  const total = Number(summary.total_capital || 0);
  const used = Number(summary.used_capital || 0);
  const left = Number(summary.remaining_capital || 0);
  const usedPct = total > 0 ? (used / total) * 100 : 0;
  const slot = topN > 0 ? total / topN : 0;
  const bought = picks.filter((p) => p.qty > 0).length;
  const skipped = picks.length - bought;
  const priceDate = picks.find((p) => p.last_price_date)?.last_price_date;

  const kpis: Array<{ label: string; value: string; sub: string; icon: typeof Wallet; cls?: string }> = [
    { label: "Total Capital", value: inr(total, 0), sub: "amount you plan to invest", icon: Wallet },
    { label: "Invested", value: inr(used), sub: `${usedPct.toFixed(1)}% of capital`, icon: ShoppingCart, cls: "text-primary" },
    { label: "Cash Left", value: inr(left), sub: "after buying whole shares", icon: Banknote, cls: left > 0 ? "text-amber-600 dark:text-amber-400" : undefined },
    { label: "Per Stock Budget", value: inr(slot, 0), sub: `capital ÷ ${topN} stocks (equal weight)`, icon: CircleDollarSign },
  ];

  return (
    <div className={SCANNER_CARD_CLS}>
      <ScannerSectionHead
        icon={<PieChart className="size-[18px]" aria-hidden="true" />}
        title="Capital Summary"
        caption={`How today's capital is split across the top ${topN} stocks${priceDate ? ` · prices as of ${niceDate(priceDate)}` : ""}`}
      />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {kpis.map((k) => (
          <div key={k.label} className="nx-stat-card rounded-xl border border-border bg-card px-4 py-3 shadow-[0_1px_2px_rgba(16,24,40,0.05)]">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11.5px] font-semibold uppercase tracking-wide text-muted">{k.label}</span>
              <k.icon className="size-[15px] text-muted" aria-hidden="true" />
            </div>
            <div className={`mt-1 font-heading text-[20px] font-bold leading-tight tabular-nums ${k.cls ?? "text-heading"}`}>{k.value}</div>
            <div className="text-[11.5px] text-muted">{k.sub}</div>
          </div>
        ))}
      </div>

      <div className="mt-4 rounded-xl border border-border bg-surface/60 p-4">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[12.5px]">
          <span className="font-semibold text-heading">Capital used</span>
          <span className="text-muted">
            <b className="text-primary">{inr(used, 0)}</b> invested · <b className="text-amber-600 dark:text-amber-400">{inr(left, 0)}</b> cash
          </span>
        </div>
        <div className="flex h-2.5 overflow-hidden rounded-full bg-surface-alt" aria-hidden="true">
          <div className="h-full bg-primary" style={{ width: `${Math.min(100, usedPct)}%` }} />
          <div className="h-full bg-amber-400/80" style={{ width: `${Math.max(0, 100 - usedPct)}%` }} />
        </div>
        <p className="mt-3 flex items-start gap-1.5 text-[12px] leading-relaxed text-muted">
          <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
          <span>
            Each stock gets the same budget ({inr(slot, 0)}) and only whole shares are bought, so a little cash is left over.
            {skipped > 0 ? ` ${skipped} stock${skipped > 1 ? "s were" : " was"} skipped because one share costs more than the budget.` : ` All ${bought} stocks could be bought.`}
            {reuseLeftoverCash ? " Leftover cash is reused for skipped stocks." : ""}
          </span>
        </p>
      </div>
    </div>
  );
}

// ── Investment Result ───────────────────────────────────────────────────────
export function EodInvestmentTable({ picks: allPicks, totalCapital, topScore, universeLabel, action }: {
  /** every pick; the ones that could not be bought are listed by EodSkippedStocks instead */
  picks: EodPick[];
  totalCapital: number;
  /** the universe's top score (= 100%) */
  topScore: number;
  universeLabel: (v: string) => string;
  action?: ReactNode;
}) {
  const picks = allPicks.filter((p) => p.qty > 0);
  const multiUniverse = new Set(picks.map((p) => p.universe)).size > 1;
  const maxAmount = picks.reduce((m, p) => Math.max(m, p.amount), 0);
  const cols: Col<EodPick>[] = [
    { key: "rank", label: "Rank", align: "center", sort: (r) => r.rank, cell: (r) => <RankBadge rank={r.rank} inPortfolio={r.qty > 0} /> },
    { key: "symbol", label: "Stock", sort: (r) => r.company_name || r.symbol, cell: (r) => <StockCell name={r.company_name || r.symbol} universe={multiUniverse ? universeLabel(r.universe) : undefined} /> },
    SECTOR_COL(),
    { key: "last_price", label: "Last Price", align: "right", sort: (r) => r.last_price, cell: (r) => <span className="font-medium tabular-nums text-heading">{inr(r.last_price)}</span> },
    {
      key: "qty", label: "Shares to Buy", align: "right", sort: (r) => r.qty,
      cell: (r) => <span className="font-heading font-bold tabular-nums text-heading">{r.qty.toLocaleString("en-IN")}</span>,
    },
    { key: "amount", label: "Amount", align: "right", sort: (r) => r.amount, cell: (r) => <span className="font-semibold tabular-nums text-heading">{r.amount > 0 ? inr(r.amount) : "—"}</span> },
    {
      key: "weight", label: "Share of Capital", align: "right", hint: "Amount ÷ total capital", sort: (r) => r.amount,
      cell: (r) => {
        const w = totalCapital > 0 ? (r.amount / totalCapital) * 100 : 0;
        const bar = maxAmount > 0 ? (r.amount / maxAmount) * 100 : 0;
        return (
          <div className="ml-auto flex w-[140px] items-center justify-end gap-2">
            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-alt" aria-hidden="true">
              <div className="h-full rounded-full bg-primary" style={{ width: `${bar}%` }} />
            </div>
            <span className="w-[48px] tabular-nums text-body">{w.toFixed(2)}%</span>
          </div>
        );
      },
    },
    { key: "perf_1M", label: "1M Return", align: "right", hint: "Price change over the last month", sort: (r) => Number(r.perf_1M ?? -1e9), cell: (r) => <span className={`font-semibold tabular-nums ${tone(r.perf_1M)}`}>{pct(r.perf_1M)}</span> },
    { key: "score", label: "Score", align: "right", hint: "Score vs the top-ranked stock (top = 100%); hover for the raw score", sort: (r) => r.score, cell: (r) => <ScoreBar score={r.score} max={topScore} /> },
  ];
  const used = picks.reduce((s, p) => s + p.amount, 0);
  return (
    <div className={SCANNER_CARD_CLS}>
      <ScannerSectionHead
        icon={<ShoppingCart className="size-[18px]" aria-hidden="true" />}
        title="EOD Investment Result"
        caption={`Stocks to buy today: the top ${picks.length} by score, with whole-share quantities · total ${inr(used)}`}
        right={action}
      />
      <EodTable rows={picks} cols={cols} emptyText="No stocks match your search." />
    </div>
  );
}

// ── Skipped stocks ──────────────────────────────────────────────────────────
/** replaced: in the top N but swapped for another stock · checked: below the top N, looked at as a
 * replacement and turned down · unbought: picked, but not even one share could be bought */
type Skipped = { stock: EodStock; kind: "replaced" | "checked" | "unbought"; budget: number };

/** why a stock was not bought: it always comes down to what one share costs */
export function skipReasonText(price: number, budget: number, leftover?: number, rollover?: boolean, kind: Skipped["kind"] = "unbought") {
  if (!(price > 0)) return "No price is available for this stock, so it cannot be bought.";
  const base = `One share costs ${inr(price)}, but each stock's budget is only ${inr(budget)}.`;
  if (kind === "checked") {
    return price > budget
      ? `${base} Stock Rollover checked it as a replacement for a skipped stock, but it does not fit the budget either, so it was skipped too.`
      : "Stock Rollover checked it as a replacement, but every slot was already filled by a better ranked stock.";
  }
  if (kind === "replaced") return `${base} Stock Rollover skipped it and bought the next ranked stock that fits the budget.`;
  const cash = leftover !== undefined ? ` The cash left after buying the other stocks is ${inr(leftover)}, which is also less than one share.` : "";
  const fix = rollover
    ? " Stock Rollover is on, but there are not enough affordable stocks in the ranking to replace it."
    : " Turn on Stock Rollover to buy the next ranked stock instead.";
  return `${base}${cash}${fix}`;
}
const skipReason = (s: Skipped, leftover: number | undefined, rollover: boolean | undefined) =>
  skipReasonText(s.stock.last_price, s.budget, leftover, rollover, s.kind);

/** The top-ranked stocks that were not bought, each with the reason: the ones Stock Rollover swapped
 * for a cheaper stock, and the ones whose single share did not fit. Renders nothing when all were bought. */
export function EodSkippedStocks({ picks, stocks, topN, leftover, rollover }: {
  picks: EodPick[];
  /** every scored stock (any order) */
  stocks: EodStock[];
  /** how many stocks the portfolio is meant to hold */
  topN: number;
  /** cash still unspent after buying */
  leftover?: number;
  rollover?: boolean;
}) {
  const bought = new Set(picks.filter((p) => p.qty > 0).map((p) => p.symbol));
  const budget = picks.find((p) => p.Investment)?.Investment ?? 0;
  const picked = new Set(picks.map((p) => p.symbol));
  // Stock Rollover reached down the ranking as far as the lowest ranked stock it bought; every stock
  // it passed over on the way was looked at and not bought, so each one is listed with its reason
  const reach = Math.max(topN, ...picks.map((p) => p.rank));
  const passedOver: Skipped[] = [...stocks]
    .filter((s) => s.rank <= reach && !picked.has(s.symbol))
    .map((stock) => ({ stock, kind: stock.rank <= topN ? "replaced" : "checked", budget }));
  const skipped: Skipped[] = [
    ...passedOver,
    // picked, but even one share could not be bought
    ...picks.filter((p) => !bought.has(p.symbol)).map((stock): Skipped => ({ stock: stock as EodStock, kind: "unbought", budget })),
  ].sort((a, b) => a.stock.rank - b.stock.rank);
  if (!skipped.length) return null;
  return (
    <div className={SCANNER_CARD_CLS}>
      <ScannerSectionHead
        icon={<AlertTriangle className="size-[18px]" aria-hidden="true" />}
        title="Skipped Stocks"
        caption={`${skipped.length} stock${skipped.length > 1 ? "s were" : " was"} skipped, because not even one share fits the budget`}
      />
      <div className="overflow-x-auto [scrollbar-width:thin]">
        <table className="w-full min-w-[820px] border-separate border-spacing-0 text-[13px]">
          <thead>
            <tr>
              {[["Rank", "text-center"], ["Stock", "text-left"], ["Sector", "text-left"], ["1 Share Costs", "text-right"], ["Budget", "text-right"], ["Why it was skipped", "text-left"]].map(([label, cls]) => (
                <th key={label} className={`bg-primary px-3 py-2 text-[12.5px] font-bold uppercase leading-5 tracking-[0.06em] text-white first:rounded-l-lg last:rounded-r-lg dark:bg-primary/85 ${cls}`}>{label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {skipped.map((r, i) => (
              <tr key={`${r.stock.symbol}-${r.stock.rank}`} className={i % 2 ? "bg-surface dark:bg-white/[0.03]" : "bg-card"}>
                <td className="border-b border-border/60 px-3 py-2.5 text-center"><RankBadge rank={r.stock.rank} /></td>
                <td className="border-b border-border/60 px-3 py-2.5 font-heading text-[13.5px] font-bold text-heading">{r.stock.company_name || r.stock.symbol}</td>
                <td className="border-b border-border/60 px-3 py-2.5 text-body">{r.stock.sector || "—"}</td>
                <td className="border-b border-border/60 px-3 py-2.5 text-right font-semibold tabular-nums text-heading">{inr(r.stock.last_price)}</td>
                <td className="border-b border-border/60 px-3 py-2.5 text-right tabular-nums text-body">{inr(r.budget)}</td>
                <td className="max-w-[380px] border-b border-border/60 px-3 py-2.5 text-[12px] leading-snug text-muted">{skipReason(r, leftover, rollover)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ── Score Result ────────────────────────────────────────────────────────────
export function EodScoreTable({ stocks, topN, universeLabel, picked }: {
  stocks: EodStock[];
  topN: number;
  universeLabel: (v: string) => string;
  /** symbols that are actually bought. Without it, the top N count as the portfolio. */
  picked?: ReadonlySet<string>;
}) {
  const [show, setShow] = useState<"all" | "top">("all");
  const maxScore = useMemo(() => stocks.reduce((m, s) => Math.max(m, s.score), 0), [stocks]);
  // a stock that was skipped (or swapped by Stock Rollover) is not in the portfolio, so the real list is used when given
  const isPicked = (s: EodStock) => (picked ? picked.has(s.symbol) : s.rank <= topN);
  const pickedCount = picked ? picked.size : Math.min(topN, stocks.length);
  const rows = show === "top" ? stocks.filter(isPicked) : stocks;
  const multiUniverse = new Set(stocks.map((p) => p.universe)).size > 1;
  const ret = (key: "perf_1M" | "perf_3M" | "perf_6M" | "perf_1Y", label: string): Col<EodStock> => ({
    key, label, align: "right", hint: `Price change over ${label.replace(" Return", "")}`,
    sort: (r) => Number(r[key] ?? -1e9),
    cell: (r) => <span className={`font-semibold tabular-nums ${tone(r[key])}`}>{pct(r[key])}</span>,
  });
  const cols: Col<EodStock>[] = [
    { key: "rank", label: "Rank", align: "center", sort: (r) => r.rank, cell: (r) => <RankBadge rank={r.rank} inPortfolio={isPicked(r)} /> },
    { key: "symbol", label: "Stock", sort: (r) => r.company_name || r.symbol, cell: (r) => <StockCell name={r.company_name || r.symbol} universe={multiUniverse ? universeLabel(r.universe) : undefined} /> },
    SECTOR_COL(),
    {
      key: "status", label: "Status", align: "center", sort: (r) => (isPicked(r) ? 0 : 1),
      cell: (r) => isPicked(r)
        ? <span className="rounded-full bg-primary/12 px-2 py-0.5 text-[11.5px] font-semibold text-primary">In portfolio</span>
        : <span className="text-[11.5px] text-muted">Not selected</span>,
    },
    { key: "last_price", label: "Last Price", align: "right", sort: (r) => r.last_price, cell: (r) => <span className="font-medium tabular-nums text-heading">{inr(r.last_price)}</span> },
    { key: "score", label: "Score", align: "right", hint: "Score vs the top-ranked stock (top = 100%); hover for the raw score", sort: (r) => r.score, cell: (r) => <ScoreBar score={r.score} max={maxScore} /> },
    ret("perf_1M", "1M Return"),
    ret("perf_3M", "3M Return"),
    ret("perf_6M", "6M Return"),
    ret("perf_1Y", "1Y Return"),
    { key: "vol_3M", label: "3M Volatility", align: "right", hint: "How much the price swings (annualised, lower = steadier)", sort: (r) => Number(r.vol_3M ?? 1e9), cell: (r) => <span className="tabular-nums text-body">{r.vol_3M === undefined ? "—" : `${Number(r.vol_3M).toFixed(1)}%`}</span> },
  ];
  const segBtn = (v: "all" | "top", label: ReactNode) => (
    <button
      type="button"
      role="tab"
      aria-selected={show === v}
      onClick={() => setShow(v)}
      className={`rounded-md px-3 py-1.5 text-[12.5px] font-semibold transition ${show === v ? "bg-card text-primary shadow-[0_1px_2px_rgba(16,24,40,0.08)]" : "text-muted hover:text-heading"}`}
    >
      {label}
    </button>
  );
  return (
    <div className={SCANNER_CARD_CLS}>
      <ScannerSectionHead
        icon={<ListOrdered className="size-[18px]" aria-hidden="true" />}
        title="EOD Score Result"
        caption={`Every stock in the universe ranked by your scoring formula. Score % = stock's score ÷ the top stock's score (top = 100%). ${picked ? `${pickedCount} stocks are bought.` : `The top ${topN} go into the portfolio.`}`}
        right={
          <span className="inline-flex items-center gap-1.5 text-[12.5px] text-muted">
            <Rocket className="size-4 text-primary" aria-hidden="true" />
            <b className="text-heading">{stocks.length}</b> stocks scored
          </span>
        }
      />
      <EodTable
        rows={rows}
        cols={cols}
        emptyText="No stocks match your search."
        toolbar={
          <div className="inline-flex rounded-lg border border-border bg-surface p-0.5" role="tablist" aria-label="Show">
            {segBtn("all", <>All stocks <span className="text-muted">({stocks.length})</span></>)}
            {segBtn("top", <>In portfolio <span className="text-muted">({pickedCount})</span></>)}
          </div>
        }
      />
    </div>
  );
}
