import { useCallback, useEffect, useState } from "react";
import { authFetch } from "../../utils/authGuard";
import StrategySetupModal from "./StrategySetupModal";

// Same Strategies / Portfolios activation list FastForward2.tsx renders
// (tabs, search, execution-day filter, Status / Instances / Execution On
// rows) — used inside StraddleAlertButton.tsx to pick what gets activated
// when the straddle alert fires. "Activate" here doesn't activate now: it
// hands the row back to the caller via onPickStrategy / onPickPortfolio.

const ACTIVATION_MODE = "fast-forward";
const PAGE_SIZE = 10;
const FILTER_DAYS = [
  { label: "M", val: 1 }, { label: "T", val: 2 }, { label: "W", val: 3 }, { label: "Th", val: 4 },
  { label: "F", val: 5 }, { label: "Sa", val: 6 }, { label: "Su", val: 0 },
];
const ROW_DAYS = [
  { label: "M", val: 1 }, { label: "T", val: 2 }, { label: "W", val: 3 }, { label: "TH", val: 4 },
  { label: "F", val: 5 }, { label: "SA", val: 6 }, { label: "SU", val: 0 },
];

type Tab = "strategies" | "portfolios";

export interface PickerStrategy {
  _id: string; name?: string; underlying?: string; execution_days?: number[];
  setup_complete?: boolean; deployed_count?: number;
}
export interface PickerPortfolio { _id: string; name?: string; strategy_ids?: string[] }

export default function TriggerTargetPicker({
  apiBase,
  selectedId,
  onPickStrategy,
  onPickPortfolio,
}: {
  apiBase: string; // algo-2_0 ".../algo"
  selectedId?: string;
  onPickStrategy: (s: PickerStrategy) => void;
  onPickPortfolio: (p: PickerPortfolio) => void;
}) {
  const [tab, setTab] = useState<Tab>("strategies");
  const [strategies, setStrategies] = useState<PickerStrategy[]>([]);
  const [portfolios, setPortfolios] = useState<PickerPortfolio[]>([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState("");
  const [dayFilter, setDayFilter] = useState<number | null>(null);
  const [page, setPage] = useState(1);
  const [setupStrategyId, setSetupStrategyId] = useState<string | null>(null);

  const fetchData = useCallback(async (t: Tab) => {
    setLoading(true);
    try {
      const url = t === "portfolios"
        ? `${apiBase}/portfolio/list`
        : `${apiBase}/strategy/list-with-status?activation_mode=${encodeURIComponent(ACTIVATION_MODE)}`;
      const res = await authFetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (t === "portfolios") setPortfolios(Array.isArray(data?.portfolios) ? data.portfolios : []);
      else setStrategies(Array.isArray(data?.strategies) ? data.strategies : []);
    } catch (err) {
      console.error("[TriggerTargetPicker] fetch error:", err);
    } finally {
      setLoading(false);
    }
  }, [apiBase]);

  useEffect(() => {
    fetchData(tab);
  }, [tab, fetchData]);

  useEffect(() => setPage(1), [tab, search, dayFilter]);

  const q = search.trim().toLowerCase();
  const items: (PickerStrategy | PickerPortfolio)[] = (tab === "portfolios" ? portfolios : strategies).filter((item) => {
    if (q && !(item.name ?? "").toLowerCase().includes(q)) return false;
    if (dayFilter !== null && tab === "strategies") {
      const days = (item as PickerStrategy).execution_days ?? [1, 2, 3, 4, 5];
      if (!days.includes(dayFilter)) return false;
    }
    return true;
  });
  const totalPages = Math.max(1, Math.ceil(items.length / PAGE_SIZE));
  const pageSafe = Math.min(page, totalPages);
  const pageItems = items.slice((pageSafe - 1) * PAGE_SIZE, pageSafe * PAGE_SIZE);

  return (
    <div>
      {/* Tab bar + search + filters */}
      <div className="flex flex-wrap items-center gap-2 mb-3">
        <div className="flex border border-primary/25 rounded-lg overflow-hidden text-[13px] font-medium shrink-0">
          {(["strategies", "portfolios"] as const).map((t, i) => (
            <button key={t} type="button" onClick={() => setTab(t)}
              className={`px-4 py-[7px] whitespace-nowrap transition-colors ${i === 0 ? "rounded-l-lg border-r border-primary/25" : "rounded-r-lg"} ${tab === t ? "bg-primary/10 text-primary font-semibold" : "bg-card text-body hover:bg-surface-alt/60"}`}>
              {t === "strategies" ? "Strategies" : "Portfolios"}
            </button>
          ))}
        </div>

        <div className="relative flex-1 min-w-[180px] max-w-[260px]">
          <svg className="absolute left-2 top-1/2 -translate-y-1/2 w-4 h-4 text-muted" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-5.197-5.197m0 0A7.5 7.5 0 105.196 5.196a7.5 7.5 0 0010.607 10.607z" /></svg>
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={tab === "portfolios" ? "Search Portfolios" : "Search Strategies"}
            className="w-full pl-7 pr-3 py-[7px] border border-primary/25 rounded-lg text-[13px] text-heading placeholder:text-muted outline-none focus:border-primary bg-card" />
        </div>

        {tab === "strategies" && (
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-[12px] text-body">Filter Execution Days</span>
            {FILTER_DAYS.map((d) => (
              <button key={d.val} type="button" onClick={() => setDayFilter((prev) => (prev === d.val ? null : d.val))}
                className={`w-7 h-7 rounded-full border text-[11px] font-semibold transition-colors ${dayFilter === d.val ? "border-primary bg-primary/10 text-primary" : "border-primary/25 bg-card text-body hover:border-primary hover:text-primary"}`}>
                {d.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Table */}
      <div className="grid grid-cols-[1fr_130px_110px_230px_210px] gap-4 px-3 py-[10px] rounded bg-surface-alt/60 text-body text-xs font-medium">
        <span>{tab === "portfolios" ? `Portfolio (${items.length})` : `Strategy (${items.length})`}</span>
        <span>Status</span>
        <span>Instances</span>
        <span>Execution On</span>
        <span></span>
      </div>

      <div className="max-h-[42vh] overflow-auto">
        {loading ? (
          <div className="mt-3 px-3 py-8 text-center text-[13px] text-muted">Loading…</div>
        ) : pageItems.length === 0 ? (
          <div className="mt-3 px-3 py-8 text-center text-[13px] text-muted border border-dashed border-primary/25 rounded-lg bg-card">
            No {tab === "portfolios" ? "portfolios" : "strategies"} found.
          </div>
        ) : pageItems.map((item) => {
          const isPortfolio = tab === "portfolios";
          const st = item as PickerStrategy;
          const metaPrimary = isPortfolio ? "PORTFOLIO" : (st.underlying ?? "—");
          const metaSecondary = isPortfolio ? `${(item as PickerPortfolio).strategy_ids?.length ?? 0} Strategies` : "INTRADAY";
          const execDays = st.execution_days ?? [1, 2, 3, 4, 5];
          const setupComplete = isPortfolio || !!st.setup_complete;
          const isSelected = selectedId === item._id;
          return (
            <div key={item._id}
              className={`group mt-2 grid grid-cols-[1fr_130px_110px_230px_210px] gap-4 items-center px-3 py-[12px] border rounded-lg transition-colors ${isSelected ? "border-primary border-l-4 bg-primary/10 ring-1 ring-primary/40" : "border-primary/25 bg-card hover:bg-surface-alt/60"}`}>
              <div className="min-w-0">
                <div className="text-[13px] font-medium text-heading truncate">{item.name ?? "Untitled"}</div>
                <div className="text-[11px] text-body mt-[2px]">{metaPrimary} • {metaSecondary}</div>
              </div>
              <div>
                {setupComplete ? (
                  <span className="inline-flex items-center px-3 py-[4px] rounded border border-emerald-500 bg-emerald-500/10 text-emerald-600 text-[11px] font-semibold whitespace-nowrap">Ready to deploy</span>
                ) : (
                  <span className="inline-flex items-center px-3 py-[4px] rounded border border-amber-500 bg-amber-500/10 text-amber-600 text-[11px] font-semibold whitespace-nowrap">Setup Pending</span>
                )}
              </div>
              <div>
                <span className="inline-flex items-center px-3 py-[4px] rounded border border-primary/25 bg-surface-alt/60 text-body text-[11px] font-medium whitespace-nowrap">
                  {isPortfolio ? "0" : (st.deployed_count ?? 0)} Deployed
                </span>
              </div>
              <div className="flex items-center gap-1">
                {ROW_DAYS.map((d) => {
                  const active = !isPortfolio && execDays.includes(d.val);
                  return (
                    <span key={d.val} className={`inline-flex items-center justify-center w-7 h-7 rounded-full text-[10px] font-semibold border ${active ? "border-primary bg-primary/10 text-primary" : "border-primary/25 bg-card text-muted"}`}>
                      {isPortfolio ? "-" : d.label}
                    </span>
                  );
                })}
              </div>
              <div className={`flex items-center gap-2 justify-end transition-opacity ${isSelected ? "opacity-100" : "opacity-0 group-hover:opacity-100"}`}>
                <button type="button" onClick={() => !isPortfolio && setSetupStrategyId(item._id)} disabled={isPortfolio}
                  className="h-8 px-3 rounded-md border border-primary/25 bg-card text-heading text-xs font-medium hover:bg-surface-alt/60 disabled:cursor-not-allowed disabled:opacity-40 transition-colors whitespace-nowrap">
                  Edit Setup
                </button>
                <button type="button" disabled={!setupComplete}
                  onClick={() => (isPortfolio ? onPickPortfolio(item as PickerPortfolio) : onPickStrategy(st))}
                  className="h-8 px-3 rounded-md bg-primary text-white text-xs font-medium hover:bg-primary disabled:cursor-not-allowed disabled:opacity-40 transition-colors whitespace-nowrap">
                  {isSelected ? "Selected ✓" : "Activate on Trigger"}
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {items.length > PAGE_SIZE && (
        <div className="flex items-center justify-between mt-3 px-1">
          <span className="text-[12px] text-body">
            Showing {(pageSafe - 1) * PAGE_SIZE + 1}–{Math.min(pageSafe * PAGE_SIZE, items.length)} of {items.length}
          </span>
          <div className="flex items-center gap-1">
            <button type="button" onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={pageSafe <= 1}
              className="h-8 px-3 rounded-md border border-primary/25 bg-card text-heading text-xs font-medium hover:bg-surface-alt/60 disabled:cursor-not-allowed disabled:opacity-40 transition-colors">Prev</button>
            {Array.from({ length: totalPages }, (_, i) => i + 1)
              .filter((p) => p === 1 || p === totalPages || Math.abs(p - pageSafe) <= 1)
              .reduce<(number | "ellipsis")[]>((acc, p) => {
                const prev = acc[acc.length - 1];
                if (typeof prev === "number" && p - prev > 1) acc.push("ellipsis");
                acc.push(p);
                return acc;
              }, [])
              .map((p, idx) => p === "ellipsis" ? (
                <span key={`e${idx}`} className="px-1 text-[12px] text-muted">…</span>
              ) : (
                <button key={p} type="button" onClick={() => setPage(p)}
                  className={`h-8 min-w-8 px-2 rounded-md text-xs font-medium transition-colors ${p === pageSafe ? "bg-primary text-white" : "border border-primary/25 bg-card text-heading hover:bg-surface-alt/60"}`}>
                  {p}
                </button>
              ))}
            <button type="button" onClick={() => setPage((p) => Math.min(totalPages, p + 1))} disabled={pageSafe >= totalPages}
              className="h-8 px-3 rounded-md border border-primary/25 bg-card text-heading text-xs font-medium hover:bg-surface-alt/60 disabled:cursor-not-allowed disabled:opacity-40 transition-colors">Next</button>
          </div>
        </div>
      )}

      {setupStrategyId && (
        <StrategySetupModal
          strategyId={setupStrategyId}
          strategyName={strategies.find((s) => s._id === setupStrategyId)?.name ?? "Strategy"}
          activationMode={ACTIVATION_MODE}
          onClose={() => setSetupStrategyId(null)}
          onSaved={() => fetchData("strategies")}
          apiBase={apiBase}
        />
      )}
    </div>
  );
}
