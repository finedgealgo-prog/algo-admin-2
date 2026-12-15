import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router";
import StatusToast, { type ToastMessage } from "../../components/common/StatusToast";
import { createPortal } from "react-dom";
import { AlertCircle, Calculator, Layers, Loader2, Rocket, RotateCcw, Sigma, SlidersHorizontal, Wallet } from "lucide-react";
import PageBreadcrumb from "../../components/common/PageBreadCrumb";
import PageMeta from "../../components/common/PageMeta";
import DateInput from "../../components/ui/DateInput";
import MultiSelectField from "../../components/scanner/MultiSelectField";
import FormulaInput from "../../components/scanner/FormulaInput";
import InfoTip from "../../components/scanner/InfoTip";
import { validateFormula } from "../../components/scanner/formula";
import { BACKTEST_INDEX_VALUES, universeName } from "../../components/scanner/universes";
import { FormField, FormSection, SBT_INPUT, ToggleSwitch } from "../../components/scanner/FormParts";
import { rolloverPicks } from "../../components/scanner/stockRollover";
import { EodCapitalSummary, EodInvestmentTable, EodScoreTable, EodSkippedStocks, type EodStock } from "../../components/scanner/EodResults";

import { clampDate, useScannerDataRange } from "../../utils/scannerDataRange";
const SIGMA_API_BASE = ((import.meta.env.VITE_SCANNER_API_BASE_URL as string) || "http://localhost:8000/scanner").replace(/\/+$/, "");
// stock rollover looks this far down the ranking for a stock it can afford (Exit Rank is set on Backtest)
const ROLLOVER_MAX_RANK = 25;
const DEFAULT_FORMULA = "((70% * 6 Month Volatility) + (20% * 3 Month Performance) + (10% * 1 Year Performance)) / 3 Month Volatility";

type OptionItem = {
  label: string;
  value: string;
};

type ScoreRow = Record<string, unknown>;

type InvestmentRow = Record<string, unknown> & {
  rank: number;
  universe: string;
  symbol: string;
  sector: string;
  last_price: number;
  score: number;
  qty: number;
  amount: number;
  Investment: number;
};

type CapitalSummary = {
  total_capital: number;
  used_capital: number;
  remaining_capital: number;
};

type FilterState = {
  indices: string[];
  sectors: string[];
  minPrice: string;
  maxPrice: string;
  scoreDate: string;
  formula: string;
  capital: string;
  topN: string;
  /** stock rollover: a stock too expensive for its share is replaced by the next ranked one, up to this rank */
  stockRollover: boolean;
  scoreModel: string;
};

const DEFAULT_FILTERS: FilterState = {
  indices: ["nifty_50"],
  sectors: [],
  minPrice: "",
  maxPrice: "",
  scoreDate: todayYmd(),
  formula: DEFAULT_FORMULA,
  capital: "1000000",
  topN: "12",
  stockRollover: false,
  scoreModel: "current",
};

function todayYmd() {
  return new Date().toISOString().slice(0, 10);
}

function toFiniteNumber(value: unknown, fallback = 0) {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : fallback;
}

function getStringValue(value: unknown) {
  return typeof value === "string" ? value : String(value ?? "");
}

function getRank(row: Record<string, unknown>) {
  const rank = row.rank ?? row.Rank ?? row.rank_no;
  return toFiniteNumber(rank, Number.MAX_SAFE_INTEGER);
}

const METRIC_SUFFIXES = ["1D","2D","3D","4D","5D","6D","1W","2W","3W","1M","2M","3M","4M","5M","6M","7M","8M","9M","10M","11M","1Y"] as const;

function normalizeScoreRows(payload: unknown): ScoreRow[] {
  if (!Array.isArray(payload)) return [];
  return payload.map((entry) => {
    const row = (entry && typeof entry === "object" ? entry : {}) as Record<string, unknown>;
    const normalized: Record<string, unknown> = {
      ...row,
      rank: getRank(row),
      universe: getStringValue(row.universe),
      symbol: getStringValue(row.symbol),
      sector: getStringValue(row.sector),
      last_price: toFiniteNumber(row.last_price),
      score: toFiniteNumber(row.score),
    };
    for (const sfx of METRIC_SUFFIXES) {
      normalized[`perf_${sfx}`]  = toFiniteNumber(row[`perf_${sfx}`], NaN);
      normalized[`vol_${sfx}`]   = toFiniteNumber(row[`vol_${sfx}`], NaN);
      normalized[`slope_${sfx}`] = toFiniteNumber(row[`slope_${sfx}`], NaN);
    }
    return normalized;
  });
}

function generateInvestmentPortfolio(rows: ScoreRow[], totalCapital: number, topN: number, rolloverExitRank = 0) {
  const safeTopN = Math.max(1, topN);
  const sorted = [...rows].sort((left, right) => getRank(left) - getRank(right));
  // with rollover, a stock that costs more than its share gives the slot to the next ranked one
  const rankedRows = rolloverExitRank > 0
    ? rolloverPicks(sorted, safeTopN, rolloverExitRank, totalCapital, getRank, (row) => toFiniteNumber(row.last_price))
    : sorted.slice(0, safeTopN);
  const equalInvestment = totalCapital / safeTopN;
  let usedCapital = 0;

  const portfolio: InvestmentRow[] = rankedRows.map((row) => {
    const lastPrice = toFiniteNumber(row.last_price);
    const quantity = lastPrice > 0 ? Math.floor(equalInvestment / lastPrice) : 0;
    const amount = quantity * lastPrice;
    usedCapital += amount;

    return {
      ...row,
      rank: getRank(row),
      universe: getStringValue(row.universe),
      symbol: getStringValue(row.symbol),
      sector: getStringValue(row.sector),
      last_price: lastPrice,
      score: toFiniteNumber(row.score),
      qty: quantity,
      amount,
      Investment: equalInvestment,
    };
  });

  // Equal-split slots leave stocks priced above `equalInvestment` at qty 0, while their
  // share of capital sits idle in the pool. Reallocate that leftover pool, rank by rank,
  // to buy at least one share of any zero-qty stock that the pool can now afford.
  let leftoverCapital = totalCapital - usedCapital;
  for (const entry of portfolio) {
    if (entry.qty === 0 && entry.last_price > 0 && leftoverCapital >= entry.last_price) {
      entry.qty = 1;
      entry.amount = entry.last_price;
      leftoverCapital -= entry.last_price;
      usedCapital += entry.last_price;
    }
  }

  const summary: CapitalSummary = {
    total_capital: totalCapital,
    used_capital: Number(usedCapital.toFixed(2)),
    remaining_capital: Number((totalCapital - usedCapital).toFixed(2)),
  };

  return { portfolio, summary };
}

const optNum = (v: unknown) => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? undefined : Number(v));

function toEodStock(row: ScoreRow): EodStock {
  return {
    rank: getRank(row),
    universe: getStringValue(row.universe),
    symbol: getStringValue(row.symbol),
    company_name: getStringValue(row.company_name) || undefined,
    sector: getStringValue(row.sector),
    last_price: toFiniteNumber(row.last_price),
    score: toFiniteNumber(row.score),
    last_price_date: row.last_price_date ? String(row.last_price_date) : undefined,
    perf_1M: optNum(row.perf_1M),
    perf_3M: optNum(row.perf_3M),
    perf_6M: optNum(row.perf_6M),
    perf_1Y: optNum(row.perf_1Y),
    vol_3M: optNum(row.vol_3M),
  };
}

export default function EodScorePage() {
  const navigate = useNavigate();
  const [filters, setFilters] = useState<FilterState>(DEFAULT_FILTERS);
  // only dates the scanner has data for: not before the first saved day, not in the future,
  // and today only after the 6 PM IST sync (until then the latest day is the previous trading day)
  const dataRange = useScannerDataRange();
  useEffect(() => {
    if (!dataRange.max) return;
    setFilters((c) => {
      const next = clampDate(c.scoreDate, dataRange);
      return next === c.scoreDate ? c : { ...c, scoreDate: next };
    });
  }, [dataRange, filters.scoreDate]);
  // same list as Backtest → Stock Universe (GET /universes)
  const [universes, setUniverses] = useState<OptionItem[]>([]);
  const [sectors, setSectors] = useState<OptionItem[]>([]);
  const [loadingMeta, setLoadingMeta] = useState(true);
  const [scoreLoading, setScoreLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState<ToastMessage | null>(null); // toast: shows above the invest dialog too
  const [scoreRows, setScoreRows] = useState<ScoreRow[]>([]);
  // price bounds the shown picks were scored with (0 = no limit); an investment saves these
  const [investmentRows, setInvestmentRows] = useState<InvestmentRow[]>([]);
  const [summary, setSummary] = useState<CapitalSummary>({ total_capital: 0, used_capital: 0, remaining_capital: 0 });

  // after a score finishes the page scrolls down to the results
  const resultsRef = useRef<HTMLDivElement>(null);
  const [scoredCount, setScoredCount] = useState(0);
  useEffect(() => {
    if (scoredCount > 0) resultsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [scoredCount]);


  useEffect(() => {
    let active = true;

    const loadMeta = async () => {
      try {
        setLoadingMeta(true);
        const [universesResponse, sectorsResponse] = await Promise.all([
          fetch(`${SIGMA_API_BASE}/universes`).catch(() => null),
          fetch(`${SIGMA_API_BASE}/sectors`),
        ]);

        if (!sectorsResponse.ok) {
          throw new Error("Scanner metadata fetch failed.");
        }

        const toItems = (json: { items?: OptionItem[] } | OptionItem[]): OptionItem[] =>
          Array.isArray(json) ? json : Array.isArray(json?.items) ? json.items : [];
        let universeItems = universesResponse?.ok ? toItems(await universesResponse.json()) : [];
        if (!universeItems.length) {
          // older backend without /universes: the known universes out of /indexes
          const indexesResponse = await fetch(`${SIGMA_API_BASE}/indexes`);
          if (!indexesResponse.ok) throw new Error("Scanner metadata fetch failed.");
          universeItems = toItems(await indexesResponse.json()).filter((item) => BACKTEST_INDEX_VALUES.has(item.value));
        }
        const sectorJson = await sectorsResponse.json();
        if (!active) return;

        setUniverses(universeItems.map((item) => ({ ...item, label: universeName(item.value) })));
        setSectors(Array.isArray(sectorJson?.items) ? sectorJson.items : Array.isArray(sectorJson) ? sectorJson : []);
      } catch (fetchError) {
        if (!active) return;
        setError(fetchError instanceof Error ? fetchError.message : "Unable to load scanner filters.");
      } finally {
        if (active) {
          setLoadingMeta(false);
        }
      }
    };

    loadMeta();

    return () => {
      active = false;
    };
  }, []);

  const handleFieldChange = (key: keyof FilterState, value: string | string[] | boolean) => {
    setFilters((current) => ({ ...current, [key]: value }));
  };

  const handleScore = async () => {
    try {
      setScoreLoading(true);
      setError("");

      const totalCapital = Math.max(0, toFiniteNumber(filters.capital, 1_000_000));
      const topN = Math.max(1, toFiniteNumber(filters.topN, 12));
      const exitRank = Math.max(topN, ROLLOVER_MAX_RANK);
      const payload = {
        index_name: filters.indices,
        sectors: filters.sectors,
        min_price: toFiniteNumber(filters.minPrice, 0) <= 0 ? null : toFiniteNumber(filters.minPrice),
        max_price: toFiniteNumber(filters.maxPrice, 0) <= 0 ? null : toFiniteNumber(filters.maxPrice),
        top_n: topN,
        total_capital: totalCapital,
        score_date: filters.scoreDate || todayYmd(),
        formula: filters.formula || DEFAULT_FORMULA,
        score_model: "current",
      };

      const response = await fetch(`${SIGMA_API_BASE}/eod_scoring`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const json = await response.json();
      if (!response.ok || json?.status === "error") {
        throw new Error(getStringValue(json?.message || "Unable to fetch score results."));
      }

      const nextScoreRows = normalizeScoreRows(json?.stocks_scored);
      const generated = generateInvestmentPortfolio(nextScoreRows, totalCapital, topN, filters.stockRollover ? exitRank : 0);

      setScoreRows(nextScoreRows);
      setInvestmentRows(generated.portfolio);
      setSummary(generated.summary);
      setScoredCount((count) => count + 1);
    } catch (scoreError) {
      setError(scoreError instanceof Error ? scoreError.message : "Unable to fetch score results.");
    } finally {
      setScoreLoading(false);
    }
  };

  const handleReset = () => {
    setFilters(DEFAULT_FILTERS);
    setError("");
    setScoreRows([]);
    setInvestmentRows([]);
    setSummary({ total_capital: 0, used_capital: 0, remaining_capital: 0 });
  };

  // Invest Now: open Backtest with this score setup filled in; everything else (rebalance, regime
  // filter, stop loss...) is set there before the strategy is saved
  const investNow = () => {
    const min = toFiniteNumber(filters.minPrice, 0);
    const max = toFiniteNumber(filters.maxPrice, 0);
    navigate("/scanner/backtest", {
      state: {
        fromEodScore: {
          indexes: filters.indices,
          sectors: filters.sectors,
          formula: filters.formula,
          starting_capital: String(Math.max(0, toFiniteNumber(filters.capital, 0))),
          entry_rank: String(Math.max(1, toFiniteNumber(filters.topN, 12))),
          stock_rollover: filters.stockRollover,
          price_filter_status: min > 0 || max > 0,
          stock_price_min: String(min > 0 ? min : 0),
          stock_price_max: String(max > 0 ? max : 0),
          start_date: filters.scoreDate,
        },
      },
    });
  };

  const formulaIssue = useMemo(() => validateFormula(filters.formula), [filters.formula]);
  const scoreStocks = useMemo(() => scoreRows.map(toEodStock), [scoreRows]);
  const picks = useMemo(
    () => investmentRows.map((row) => ({ ...toEodStock(row), qty: row.qty, amount: row.amount, Investment: row.Investment })),
    [investmentRows],
  );
  const universeLabel = (v: string) => universes.find((u) => u.value === v)?.label ?? universeName(v);
  // Invest Now needs a score result with at least one stock that can be bought
  const canInvest = !scoreLoading && picks.some((pick) => pick.qty > 0);
  const chip = "rounded-full border border-border bg-surface px-3 py-1 font-medium text-body";

  return (
    <>
      <PageMeta title="FinEdge Scanner | EOD Score" description="End of day scanner and score allocator" />
      <StatusToast toast={notice} onClose={() => setNotice(null)} />

      <div className="min-h-screen px-4 pt-4 pb-[140px] text-heading md:px-6 md:pt-6">
        <PageBreadcrumb pageTitle="EOD Score" />

        <div className="grid grid-cols-1 gap-4">
          {/* no overflow-hidden: the dropdowns may extend past the card */}
          <section className="rounded-2xl border border-border bg-card shadow-theme-xs">
            <header className="flex flex-wrap items-center justify-between gap-3 rounded-t-2xl border-b border-border bg-gradient-to-r from-primary/10 via-transparent to-transparent px-5 py-4 sm:px-6">
              <div className="flex items-center gap-3">
                <span className="flex size-10 items-center justify-center rounded-xl bg-primary text-white shadow-[0_8px_20px_-8px_rgb(var(--nx-primary-rgb)/0.8)]">
                  <SlidersHorizontal className="size-5" aria-hidden="true" />
                </span>
                <div>
                  <h3 className="font-heading text-base font-bold text-heading">EOD Score Setup</h3>
                  <p className="text-xs text-muted">Score shortlisted stocks, review capital allocation, and invest from the same workspace.</p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className={chip}>{loadingMeta ? "Loading filters..." : `${universes.length} indices · ${sectors.length} sectors`}</span>
                <span className={chip}>Score date {filters.scoreDate || "--"}</span>
              </div>
            </header>

            <div className="grid gap-4 p-4 sm:p-6 lg:grid-cols-2">
              <FormSection icon={Layers} title="Stock Universe" hint="Which stocks are eligible">
                <MultiSelectField className="" label="Index" required options={universes} value={filters.indices} placeholder="Select Index" onChange={(v) => handleFieldChange("indices", v)} />
                <MultiSelectField className="" label="Sector" options={sectors} value={filters.sectors} placeholder="All sectors" onChange={(v) => handleFieldChange("sectors", v)} />
                <FormField label="Min Price" prefix="₹">
                  <input className={`${SBT_INPUT} pl-8`} inputMode="decimal" placeholder="No minimum" value={filters.minPrice} onChange={(e) => handleFieldChange("minPrice", e.target.value)} />
                </FormField>
                <FormField label="Max Price" prefix="₹">
                  <input className={`${SBT_INPUT} pl-8`} inputMode="decimal" placeholder="No maximum" value={filters.maxPrice} onChange={(e) => handleFieldChange("maxPrice", e.target.value)} />
                </FormField>
              </FormSection>

              <div className="grid content-start gap-4">
                <FormSection icon={Wallet} title="Capital" hint="Amount, stocks and score date">
                  <FormField label="Capital" required prefix="₹">
                    <input className={`${SBT_INPUT} pl-8`} inputMode="decimal" value={filters.capital} onChange={(e) => handleFieldChange("capital", e.target.value)} />
                  </FormField>
                  <FormField label="No. of Stocks" required>
                    <input className={SBT_INPUT} inputMode="numeric" value={filters.topN} onChange={(e) => handleFieldChange("topN", e.target.value)} />
                  </FormField>
                  <FormField label="Score Date" required>
                    <DateInput className={`${SBT_INPUT} text-left`} value={filters.scoreDate} min={dataRange.min} max={dataRange.max} onChange={(v) => handleFieldChange("scoreDate", v)} placeholder="Pick score date" />
                  </FormField>
                  <div>
                    <span className="mb-1.5 block text-[11.5px] font-semibold uppercase tracking-[0.04em] text-muted">
                      Stock Rollover<InfoTip label="Stock Rollover" className="ml-1 -translate-y-px" />
                    </span>
                    <div className="flex h-10 items-center justify-between gap-3 rounded-lg border border-border bg-card px-3" title="If a stock costs more than its share of capital, buy the next ranked stock instead.">
                      <span className={`text-sm font-medium ${filters.stockRollover ? "text-primary" : "text-muted"}`}>{filters.stockRollover ? "On" : "Off"}</span>
                      <ToggleSwitch checked={filters.stockRollover} onChange={(v) => handleFieldChange("stockRollover", v)} label="Stock rollover" />
                    </div>
                  </div>
                </FormSection>
              </div>

              <FormSection icon={Sigma} title="Scoring Formula" hint="How each stock is ranked" className="lg:col-span-2">
                <div className="sm:col-span-2">
                  <FormulaInput value={filters.formula} onChange={(v) => handleFieldChange("formula", v)} />
                </div>
              </FormSection>
            </div>
          </section>

          {error ? (
            <p role="alert" className="flex items-center gap-2 rounded-xl border border-red-500/40 bg-red-500/[0.06] px-4 py-3 text-sm font-medium text-red-600 dark:text-red-400">
              <AlertCircle className="size-4 shrink-0" aria-hidden="true" /> {error}
            </p>
          ) : null}

          <div ref={resultsRef} aria-hidden="true" className="h-0 scroll-mt-20" />
          {picks.length > 0 ? (
            <>
              {/* leftover cash always buys one share of a skipped stock (generateInvestmentPortfolio) */}
              <EodCapitalSummary summary={summary} picks={picks} topN={picks.length} reuseLeftoverCash />
              <EodInvestmentTable
                picks={picks}
                totalCapital={summary.total_capital}
                topScore={scoreStocks.reduce((m, r) => Math.max(m, r.score), 0)}
                universeLabel={universeLabel}
              />
              <EodSkippedStocks picks={picks} stocks={scoreStocks} topN={picks.length} leftover={summary.remaining_capital} rollover={filters.stockRollover} />
            </>
          ) : null}

          {scoreStocks.length > 0 ? (
            <EodScoreTable
              stocks={scoreStocks}
              topN={picks.length}
              universeLabel={universeLabel}
              picked={new Set(picks.filter((pick) => pick.qty > 0).map((pick) => pick.symbol))}
            />
          ) : null}
        </div>
      </div>

      {createPortal(
        <footer data-fixed-bottom-bar className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-card/95 shadow-[0_-10px_30px_-18px_rgba(1,19,22,0.35)] backdrop-blur">
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 md:px-6">
            {formulaIssue ? (
              <p className="inline-flex items-center gap-1.5 text-xs font-medium text-red-600 dark:text-red-400">
                <AlertCircle className="size-4 shrink-0" aria-hidden="true" /> Fix the scoring formula to score: {formulaIssue}
              </p>
            ) : (
              <p className="text-xs text-muted">Fields marked <span className="font-semibold text-red-500">*</span> are required.</p>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" onClick={handleReset} className="inline-flex h-10 items-center gap-2 rounded-lg border border-border bg-card px-4 text-sm font-medium text-body transition hover:border-primary hover:text-primary">
                <RotateCcw className="size-4" aria-hidden="true" /> Reset
              </button>
              <button type="button" onClick={handleScore} disabled={scoreLoading || loadingMeta || Boolean(formulaIssue)} title={formulaIssue || undefined} className="inline-flex h-10 items-center gap-2 rounded-lg bg-primary px-5 text-sm font-semibold text-white shadow-[0_10px_24px_-12px_rgb(var(--nx-primary-rgb)/0.9)] transition hover:bg-primary-dark disabled:cursor-not-allowed disabled:opacity-60">
                {scoreLoading ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Calculator className="size-4" aria-hidden="true" />}
                {scoreLoading ? "Scoring…" : "Score"}
              </button>
              {/* only once there is a score result with stocks to buy */}
              <button
                type="button"
                onClick={investNow}
                disabled={!canInvest}
                title={canInvest ? undefined : "Score first: there is nothing to invest in yet"}
                className="inline-flex h-10 items-center gap-2 rounded-lg border border-primary bg-primary/10 px-5 text-sm font-semibold text-primary transition hover:bg-primary hover:text-white disabled:cursor-not-allowed disabled:border-border disabled:bg-surface disabled:text-muted disabled:opacity-60 disabled:hover:bg-surface disabled:hover:text-muted"
              >
                <Rocket className="size-4" aria-hidden="true" /> Invest Now
              </button>
            </div>
          </div>
        </footer>,
        document.body,
      )}

    </>
  );
}
