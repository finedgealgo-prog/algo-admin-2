import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router";
import { Activity, Banknote, Building2, IndianRupee, Percent, Scale, Search, TrendingUp, Wallet, X, type LucideIcon } from "lucide-react";
import Chart from "react-apexcharts";
import type { ApexOptions } from "apexcharts";
import PageBreadcrumb from "../../components/common/PageBreadCrumb";
import PageMeta from "../../components/common/PageMeta";
import { authFetch } from "../../utils/authGuard";

const API = ((import.meta.env.VITE_SCANNER_API_BASE_URL as string) || "http://localhost:8002/scanner").replace(/\/+$/, "");

type Company = {
  symbol: string;
  name: string | null;
  industry: string | null;
  sector: string | null;
  isin: string | null;
  quarters: number;
  from: string;
  to: string;
};

type Values = Record<string, string>;

type Period = {
  period_end: string;
  announced_date: string | null;
  filing_url: string;
  derived: boolean;
  values: Values;
  year_to_date: Values;
  revenue: number | null;
  net_profit: number | null;
  eps: number | null;
};

type Detail = {
  company: Company;
  bases: string[];
  basis: string;
  price: number | null;
  price_date: string | null;
  summary: {
    market_cap: number | null;
    pe: number | null;
    ttm_profit: number | null;
    roe: number | null;
    debt_to_equity: number | null;
    revenue_growth_yoy: number | null;
    profit_growth_yoy: number | null;
  };
  periods: Period[];
  shareholding: { period_end: string; promoter_pct: number | null; public_pct: number | null }[];
  corporate_actions: { ex_date: string | null; subject: string }[];
};

// label, XBRL field names (first one present wins), true = per-share / ratio, not rupees
type Row = [string, string[], boolean?];

const PL_ROWS: Row[] = [
  ["Revenue from operations", ["RevenueFromOperations"]],
  ["Interest earned", ["InterestEarned"]],
  ["Other income", ["OtherIncome"]],
  ["Total income", ["Income"]],
  ["Cost of materials", ["CostOfMaterialsConsumed"]],
  ["Purchase of stock-in-trade", ["PurchasesOfStockInTrade"]],
  ["Change in inventories", ["ChangesInInventoriesOfFinishedGoodsWorkInProgressAndStockInTrade"]],
  ["Employee cost", ["EmployeeBenefitExpense", "EmployeesCost"]],
  ["Interest cost", ["FinanceCosts", "InterestExpended"]],
  ["Depreciation", ["DepreciationDepletionAndAmortisationExpense"]],
  ["Other expenses", ["OtherExpenses", "OtherOperatingExpenses"]],
  ["Total expenses", ["Expenses", "ExpenditureExcludingProvisionsAndContingencies"]],
  ["Profit before tax", ["ProfitBeforeTax", "ProfitLossFromOrdinaryActivitiesBeforeTax"]],
  ["Tax", ["TaxExpense"]],
  ["Net profit", ["ProfitLossForPeriod", "ProfitLossForThePeriod", "ProfitLossFromOrdinaryActivitiesAfterTax"]],
  ["EPS (₹)", ["BasicEarningsLossPerShareFromContinuingAndDiscontinuedOperations", "BasicEarningsPerShareAfterExtraordinaryItems"], true],
  ["Diluted EPS (₹)", ["DilutedEarningsLossPerShareFromContinuingAndDiscontinuedOperations", "DilutedEarningsPerShareAfterExtraordinaryItems"], true],
];

const BS_ROWS: Row[] = [
  ["Total assets", ["Assets"]],
  ["Property, plant & equipment", ["PropertyPlantAndEquipment"]],
  ["Capital work in progress", ["CapitalWorkInProgress"]],
  ["Inventories", ["Inventories"]],
  ["Trade receivables", ["TradeReceivablesCurrent", "TradeReceivables"]],
  ["Cash and cash equivalents", ["CashAndCashEquivalents"]],
  ["Equity share capital", ["EquityShareCapital"]],
  ["Other equity (reserves)", ["OtherEquity"]],
  ["Total equity", ["Equity"]],
  ["Borrowings", ["Borrowings"]],
  ["Long-term borrowings", ["BorrowingsNoncurrent"]],
  ["Short-term borrowings", ["BorrowingsCurrent"]],
  ["Total liabilities", ["Liabilities"]],
];

const CF_ROWS: Row[] = [
  ["Cash from operating activities", ["CashFlowsFromUsedInOperatingActivities"]],
  ["Cash from investing activities", ["CashFlowsFromUsedInInvestingActivities"]],
  ["Cash from financing activities", ["CashFlowsFromUsedInFinancingActivities"]],
  ["Net change in cash", ["IncreaseDecreaseInCashAndCashEquivalents"]],
];

const TABS = [
  { id: "pl", label: "Profit & Loss" },
  { id: "bs", label: "Balance Sheet" },
  { id: "cf", label: "Cash Flow" },
  { id: "holding", label: "Shareholding" },
  { id: "actions", label: "Dividends & Actions" },
  { id: "all", label: "All Details" },
] as const;
type TabId = (typeof TABS)[number]["id"];

const inputCls = "h-10 w-full rounded-lg border border-border bg-card px-3 text-sm text-heading outline-none focus:border-primary focus:ring-4 focus:ring-primary/15";
const cardCls = "rounded-xl border border-border bg-card shadow-theme-xs";

const num = (v: number, digits = 2) => v.toLocaleString("en-IN", { minimumFractionDigits: digits, maximumFractionDigits: digits });
const crore = (v: number) => num(v / 1e7);

function monthYear(date: string) {
  return new Date(`${date}T00:00:00`).toLocaleDateString("en-GB", { month: "short", year: "numeric" });
}

function fieldLabel(field: string) {
  return field.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2");
}

// XBRL has no unit in the stored data: large numbers are rupee amounts, small ones are ratios, counts or per-share
function rawValue(value: string | undefined) {
  if (value === undefined) return "–";
  if (!/^-?\d+(\.\d+)?$/.test(value)) return value;
  const n = Number(value);
  return Math.abs(n) >= 1e5 ? `${crore(n)} Cr` : value;
}

function FinancialTable({ periods, rows, source, note }: { periods: Period[]; rows: Row[]; source: "values" | "year_to_date"; note: string }) {
  const pick = (p: Period, fields: string[]) => {
    const field = fields.find((f) => p[source][f] !== undefined);
    return field ? Number(p[source][field]) : null;
  };
  // rows that are empty or zero in every quarter (e.g. cost of materials for a finance company) are left out
  const shownRows = rows.filter(([, fields]) => periods.some((p) => !!pick(p, fields)));
  const shownPeriods = periods.filter((p) => shownRows.some(([, fields]) => pick(p, fields) !== null));

  if (!shownRows.length) return <p className="px-5 py-10 text-center text-sm text-muted">The filings for this company don’t include this.</p>;

  return (
    <>
      <p className="px-5 py-2.5 text-xs text-muted">
        {note}
        {shownPeriods.some((p) => p.derived) && " * No filing for this quarter: calculated from a later filing’s year-to-date totals."}
      </p>
      <div className="overflow-x-auto">
        <table className="w-full text-[13px]">
          <thead>
            <tr className="bg-primary text-white">
              <th className="sticky left-0 z-10 min-w-[220px] bg-primary px-5 py-2.5 text-left font-semibold">₹ Crore</th>
              {shownPeriods.map((p) => (
                <th key={p.period_end} className="whitespace-nowrap px-4 py-2.5 text-right font-semibold">{monthYear(p.period_end)}{p.derived ? " *" : ""}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shownRows.map(([label, fields, plain]) => (
              <tr key={label} className="border-b border-border/60">
                <td className="sticky left-0 bg-card px-5 py-2 font-medium text-heading">{label}</td>
                {shownPeriods.map((p) => {
                  const v = pick(p, fields);
                  return (
                    <td key={p.period_end} className={`whitespace-nowrap px-4 py-2 text-right tabular-nums ${v !== null && v < 0 ? "text-red-500" : "text-body"}`}>
                      {v === null ? "–" : plain ? num(v) : crore(v)}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function AllDetails({ periods }: { periods: Period[] }) {
  const [selected, setSelected] = useState(periods[0].period_end);
  const [query, setQuery] = useState("");
  const period = periods.find((p) => p.period_end === selected) ?? periods[0];
  const merged: Values = { ...period.year_to_date, ...period.values };
  const rows = Object.keys(merged)
    .map((field) => ({ field, label: fieldLabel(field) }))
    .filter((r) => r.label.toLowerCase().includes(query.trim().toLowerCase()))
    .sort((a, b) => a.label.localeCompare(b.label));

  return (
    <>
      <div className="flex flex-wrap items-center gap-3 px-5 py-3">
        <select className={`${inputCls} max-w-[170px]`} value={period.period_end} onChange={(e) => setSelected(e.target.value)} aria-label="Quarter">
          {periods.map((p) => <option key={p.period_end} value={p.period_end}>{monthYear(p.period_end)}</option>)}
        </select>
        <input className={`${inputCls} max-w-xs`} placeholder="Search a field…" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search a field" />
        <span className="text-xs text-muted">{rows.length} fields</span>
        <a href={period.filing_url} target="_blank" rel="noreferrer" className="ml-auto text-xs font-semibold text-primary hover:underline">Original NSE filing</a>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-[13px]">
          <tbody>
            {rows.map(({ field, label }) => (
              <tr key={field} className="border-t border-border/60 align-top">
                <td className="w-1/2 px-5 py-2 text-heading">{label}</td>
                <td className="px-5 py-2 text-right tabular-nums text-body [overflow-wrap:anywhere]">{rawValue(merged[field])}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function SimpleTable({ headers, rows, empty }: { headers: string[]; rows: string[][]; empty: string }) {
  if (!rows.length) return <p className="px-5 py-10 text-center text-sm text-muted">{empty}</p>;
  return (
    <div className="max-h-[480px] overflow-auto">
      <table className="w-full text-[13px]">
        <thead className="sticky top-0">
          <tr className="bg-primary text-left text-white">
            {headers.map((h) => <th key={h} className="px-5 py-2.5 font-semibold">{h}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i} className="border-b border-border/60">
              {row.map((cell, j) => <td key={j} className={`px-5 py-2 tabular-nums ${j ? "text-body" : "whitespace-nowrap font-medium text-heading"}`}>{cell}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Stat({ label, value, icon: Icon, tone }: { label: string; value: string; icon: LucideIcon; tone?: number | null }) {
  const color = tone == null ? "text-heading" : tone < 0 ? "text-red-500" : "text-emerald-600 dark:text-emerald-400";
  return (
    <div className={`${cardCls} flex items-start gap-3 p-4 transition hover:-translate-y-0.5 hover:border-primary/50 hover:shadow-theme-lg`}>
      <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
        <Icon className="size-5" aria-hidden="true" />
      </span>
      <div className="min-w-0">
        <div className="text-xs text-muted">{label}</div>
        <div className={`mt-0.5 font-heading text-lg font-bold tabular-nums ${color}`}>{value}</div>
      </div>
    </div>
  );
}

// symbol matches rank above name matches, so typing "ACC" lists ACC before Accelya
function searchCompanies(companies: Company[], query: string) {
  const q = query.trim().toLowerCase();
  if (!q) return companies;
  const rank = (c: Company) => {
    const symbol = c.symbol.toLowerCase();
    const name = (c.name ?? "").toLowerCase();
    if (symbol === q) return 0;
    if (symbol.startsWith(q)) return 1;
    if (name.startsWith(q)) return 2;
    if (symbol.includes(q) || name.includes(q)) return 3;
    return `${c.sector ?? ""} ${c.industry ?? ""}`.toLowerCase().includes(q) ? 4 : -1;
  };
  return companies
    .map((c) => ({ c, r: rank(c) }))
    .filter((x) => x.r >= 0)
    .sort((a, b) => a.r - b.r || a.c.symbol.localeCompare(b.c.symbol))
    .map((x) => x.c);
}

function StockSearch({ companies, selected, onSelect }: { companies: Company[]; selected: string; onSelect: (symbol: string) => void }) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const list = useRef<HTMLUListElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const matches = useMemo(() => searchCompanies(companies, query).slice(0, 50), [companies, query]);

  useEffect(() => {
    list.current?.children[active]?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const choose = (symbol: string) => {
    onSelect(symbol);
    setQuery("");
    setOpen(false);
    input.current?.blur();
  };

  return (
    <div className="relative mx-auto w-full max-w-2xl">
      <Search className="pointer-events-none absolute left-4 top-1/2 size-5 -translate-y-1/2 text-primary" aria-hidden="true" />
      <input
        ref={input}
        role="combobox"
        aria-expanded={open}
        aria-controls="stock-results"
        aria-activedescendant={open && matches[active] ? `stock-${active}` : undefined}
        aria-label="Search stock"
        autoComplete="off"
        placeholder={selected ? `${selected} — type to search another stock…` : "Type a stock name or symbol…"}
        value={query}
        onChange={(e) => { setQuery(e.target.value); setActive(0); setOpen(true); }}
        onFocus={() => setOpen(true)}
        onClick={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") { e.preventDefault(); setOpen(true); setActive((i) => Math.min(i + 1, matches.length - 1)); }
          else if (e.key === "ArrowUp") { e.preventDefault(); setActive((i) => Math.max(i - 1, 0)); }
          else if (e.key === "Enter" && open && matches[active]) { e.preventDefault(); choose(matches[active].symbol); }
          else if (e.key === "Escape") setOpen(false);
        }}
        className="h-14 w-full rounded-2xl border border-border bg-card pl-12 pr-12 text-base text-heading shadow-theme-lg outline-none transition placeholder:text-muted focus:border-primary focus:ring-4 focus:ring-primary/20"
      />
      {query && (
        <button type="button" aria-label="Clear search" onMouseDown={(e) => e.preventDefault()} onClick={() => { setQuery(""); setActive(0); input.current?.focus(); }}
          className="absolute right-4 top-1/2 -translate-y-1/2 text-muted hover:text-heading">
          <X className="size-5" aria-hidden="true" />
        </button>
      )}
      {open && (
        <div className="absolute inset-x-0 top-full z-30 mt-2 overflow-hidden rounded-xl border border-border bg-card text-left shadow-theme-lg">
          {matches.length ? (
            <ul id="stock-results" role="listbox" ref={list} className="max-h-80 overflow-y-auto">
              {matches.map((c, i) => (
                <li
                  key={c.symbol}
                  id={`stock-${i}`}
                  role="option"
                  aria-selected={i === active}
                  // mousedown, not click: the input's blur would close the list first
                  onMouseDown={(e) => { e.preventDefault(); choose(c.symbol); }}
                  onMouseEnter={() => setActive(i)}
                  className={`flex cursor-pointer items-center gap-3 border-b border-border/60 px-4 py-2.5 ${i === active ? "bg-surface-alt" : ""}`}
                >
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-xs font-bold text-primary">{c.symbol.slice(0, 2)}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold text-heading">{c.symbol}</span>
                    <span className="block truncate text-xs text-muted">{c.name}</span>
                  </span>
                  {c.sector && <span className="hidden shrink-0 rounded-full bg-surface px-2.5 py-0.5 text-[11px] text-body sm:block">{c.sector}</span>}
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-4 py-5 text-center text-sm text-muted">No stock found for “{query}”. Its data may not be downloaded yet.</p>
          )}
        </div>
      )}
    </div>
  );
}

async function getJson(url: string) {
  const res = await authFetch(url);
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new Error(body?.detail || `Request failed (${res.status})`);
  return body;
}

export default function FundamentalsPage() {
  const [companies, setCompanies] = useState<Company[] | null>(null);
  // the chosen stock lives in the URL (?symbol=ACC) so a refresh or a shared link keeps it
  const [params, setParams] = useSearchParams();
  const symbol = params.get("symbol") ?? "";
  const [basis, setBasis] = useState("");
  const select = (next: string) => { setBasis(""); setParams({ symbol: next }); };
  const [detail, setDetail] = useState<Detail | null>(null);
  const [tab, setTab] = useState<TabId>("pl");
  const [error, setError] = useState("");

  useEffect(() => {
    getJson(`${API}/fundamentals/companies`)
      .then((body) => setCompanies(body.items))
      .catch((e: Error) => { setCompanies([]); setError(e.message); });
  }, []);

  useEffect(() => {
    if (!symbol) return;
    let stale = false;
    setError("");
    getJson(`${API}/fundamentals/company/${encodeURIComponent(symbol)}?basis=${encodeURIComponent(basis)}`)
      .then((body) => { if (!stale) setDetail(body); })
      .catch((e: Error) => { if (!stale) { setDetail(null); setError(e.message); } });
    return () => { stale = true; };
  }, [symbol, basis]);

  const loading = !!symbol && !error && (detail?.company.symbol !== symbol || (!!basis && detail.basis !== basis));

  const chart = useMemo(() => {
    const periods = [...(detail?.periods ?? [])].reverse();
    const toCr = (v: number | null) => (v === null ? null : Math.round(v / 1e5) / 100);
    const options: ApexOptions = {
      chart: { toolbar: { show: false }, fontFamily: "inherit", foreColor: "#7b8794" },
      colors: ["#05a4bf", "#22c55e"],
      dataLabels: { enabled: false },
      plotOptions: { bar: { columnWidth: "65%", borderRadius: 2 } },
      xaxis: { categories: periods.map((p) => monthYear(p.period_end)), labels: { rotate: -45 } },
      yaxis: { labels: { formatter: (v) => Math.round(v).toLocaleString("en-IN") } },
      grid: { borderColor: "rgba(123,135,148,0.2)" },
      tooltip: { y: { formatter: (v) => (v == null ? "–" : `₹${num(v)} Cr`) } },
    };
    const series = [
      { name: "Revenue", data: periods.map((p) => toCr(p.revenue)) },
      { name: "Net profit", data: periods.map((p) => toCr(p.net_profit)) },
    ];
    return { options, series };
  }, [detail]);

  const s = detail?.summary;
  const percent = (v: number | null | undefined) => (v == null ? "–" : `${num(v, 1)}%`);

  return (
    <>
      <PageMeta title="Fundamentals | FinEdgeAlgo" description="Quarterly results and balance sheet of listed companies" />
      <PageBreadcrumb pageTitle="Fundamentals" />

      <div className="mx-auto w-full max-w-7xl space-y-5 font-body">
        <section className="rounded-2xl border border-border bg-gradient-to-br from-primary/15 via-surface-alt to-card px-5 py-7 text-center">
          <h1 className="font-heading text-2xl font-extrabold tracking-tight text-heading">Company Fundamentals</h1>
          <p className="mb-5 mt-1 text-[13px] text-muted">
            {companies ? `Search ${companies.length} companies by name, symbol or sector` : "Loading companies…"}
          </p>
          <StockSearch companies={companies ?? []} selected={symbol} onSelect={select} />
          {!symbol && !!companies?.length && (
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              {companies.slice(0, 8).map((c) => (
                <button key={c.symbol} type="button" onClick={() => select(c.symbol)}
                  className="rounded-full border border-border bg-card px-3.5 py-1 text-xs font-semibold text-body transition hover:border-primary hover:text-primary">
                  {c.symbol}
                </button>
              ))}
            </div>
          )}
        </section>

        {error && <div className="rounded-xl bg-red-500/10 px-4 py-2.5 text-[13px] text-red-500">{error}</div>}
        {companies?.length === 0 && !error && <p className="text-center text-sm text-muted">No fundamentals downloaded yet.</p>}
        {!symbol && !!companies?.length && (
          <div className="py-12 text-center text-muted">
            <Building2 className="mx-auto mb-3 size-10 opacity-60" aria-hidden="true" />
            <p className="text-sm">Select a stock to see its fundamentals.</p>
          </div>
        )}
        {loading && <p className="py-10 text-center text-sm text-muted">Loading {symbol}…</p>}

          {symbol && detail && !loading && s && (
            <>
              <div className={`${cardCls} flex flex-wrap items-center justify-between gap-4 p-5`}>
                <div className="flex min-w-0 items-center gap-4">
                  <span className="flex size-14 shrink-0 items-center justify-center rounded-2xl bg-primary font-heading text-lg font-extrabold text-white">
                    {detail.company.symbol.slice(0, 2)}
                  </span>
                  <div className="min-w-0">
                    <h2 className="font-heading text-xl font-extrabold text-heading">{detail.company.name ?? detail.company.symbol}</h2>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {[...new Set([detail.company.symbol, detail.company.sector, detail.company.industry, detail.company.isin])].filter(Boolean).map((tag) => (
                        <span key={tag} className="rounded-full bg-surface-alt px-2.5 py-0.5 text-[11px] font-semibold text-body">{tag}</span>
                      ))}
                    </div>
                    <p className="mt-1.5 text-xs text-muted">
                      {detail.company.quarters} quarters · {monthYear(detail.company.from)} to {monthYear(detail.company.to)}
                      {detail.periods[0].announced_date ? ` · latest result announced ${detail.periods[0].announced_date}` : ""}
                    </p>
                  </div>
                </div>
                <div className="flex flex-col items-end gap-2">
                  <div className="text-right">
                    <div className="font-heading text-3xl font-extrabold tabular-nums text-heading">{detail.price == null ? "–" : `₹${num(detail.price)}`}</div>
                    {detail.price_date && <div className="text-xs text-muted">Close on {detail.price_date}</div>}
                  </div>
                  {detail.bases.length > 1 && (
                    <div className="inline-flex rounded-lg border border-border bg-surface p-0.5">
                      {detail.bases.map((b) => (
                        <button key={b} type="button" onClick={() => setBasis(b)} aria-pressed={detail.basis === b}
                          className={`rounded-md px-3 py-1.5 text-[13px] font-semibold ${detail.basis === b ? "bg-primary text-white" : "text-muted hover:text-heading"}`}>
                          {b}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <Stat icon={IndianRupee} label="Market cap" value={s.market_cap == null ? "–" : `₹${crore(s.market_cap)} Cr`} />
                <Stat icon={Scale} label="P/E (last 4 quarters)" value={s.pe == null ? "–" : num(s.pe, 1)} />
                <Stat icon={Wallet} label="Net profit (last 4 quarters)" value={s.ttm_profit == null ? "–" : `₹${crore(s.ttm_profit)} Cr`} />
                <Stat icon={Percent} label="Return on equity" value={percent(s.roe)} />
                <Stat icon={Banknote} label="Debt to equity" value={s.debt_to_equity == null ? "–" : num(s.debt_to_equity)} />
                <Stat icon={TrendingUp} label="Revenue growth (YoY)" value={percent(s.revenue_growth_yoy)} tone={s.revenue_growth_yoy} />
                <Stat icon={Activity} label="Profit growth (YoY)" value={percent(s.profit_growth_yoy)} tone={s.profit_growth_yoy} />
                <Stat icon={Building2} label="Promoter holding" value={percent(detail.shareholding[0]?.promoter_pct)} />
              </div>

              <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
                <div className={`${cardCls} min-w-0 p-4`}>
                  <h4 className="font-heading text-sm font-bold text-heading">Revenue and net profit by quarter (₹ Cr)</h4>
                  <Chart key={`${detail.company.symbol}-${detail.basis}`} options={chart.options} series={chart.series} type="bar" height={290} />
                </div>
                <div className={`${cardCls} min-w-0 p-4`}>
                  <h4 className="font-heading text-sm font-bold text-heading">Who owns it</h4>
                  {detail.shareholding[0]?.promoter_pct != null ? (
                    <>
                      <p className="text-xs text-muted">As of {monthYear(detail.shareholding[0].period_end)}</p>
                      <Chart
                        key={detail.company.symbol}
                        type="donut"
                        height={260}
                        series={[detail.shareholding[0].promoter_pct, detail.shareholding[0].public_pct ?? 0]}
                        options={{
                          labels: ["Promoters", "Public"],
                          colors: ["#05a4bf", "#f59e0b"],
                          chart: { fontFamily: "inherit", foreColor: "#7b8794" },
                          legend: { position: "bottom" },
                          stroke: { width: 0 },
                          dataLabels: { formatter: (v) => `${Number(v).toFixed(1)}%` },
                        }}
                      />
                    </>
                  ) : (
                    <p className="py-16 text-center text-sm text-muted">No shareholding data.</p>
                  )}
                </div>
              </div>

              <div className={`${cardCls} overflow-hidden`}>
                <div className="flex flex-wrap gap-1 border-b border-border p-2" role="tablist">
                  {TABS.map((t) => (
                    <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)}
                      className={`rounded-md px-3.5 py-1.5 text-[13px] font-semibold ${tab === t.id ? "bg-primary text-white" : "text-muted hover:text-heading"}`}>
                      {t.label}
                    </button>
                  ))}
                </div>
                {tab === "pl" && <FinancialTable periods={detail.periods} rows={PL_ROWS} source="values" note="Each column is that quarter only. Newest first." />}
                {tab === "bs" && <FinancialTable periods={detail.periods} rows={BS_ROWS} source="values" note="Position on the last day of the period. Companies file this every six months." />}
                {tab === "cf" && <FinancialTable periods={detail.periods} rows={CF_ROWS} source="year_to_date" note="Totals from the start of the financial year (April) up to that month." />}
                {tab === "holding" && (
                  <SimpleTable
                    headers={["Quarter", "Promoters", "Public"]}
                    rows={detail.shareholding.map((h) => [monthYear(h.period_end), percent(h.promoter_pct), percent(h.public_pct)])}
                    empty="No shareholding data for this company."
                  />
                )}
                {tab === "actions" && (
                  <SimpleTable
                    headers={["Ex-date", "Action"]}
                    rows={detail.corporate_actions.map((a) => [a.ex_date ?? "–", a.subject])}
                    empty="No dividends or corporate actions since 2019."
                  />
                )}
                {tab === "all" && <AllDetails key={`${detail.company.symbol}-${detail.basis}`} periods={detail.periods} />}
              </div>
            </>
          )}
      </div>
    </>
  );
}
