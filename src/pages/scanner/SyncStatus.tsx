// SyncStatus.tsx
// ──────────────
// Investors → Scanner Sync Status (admin / sub-admin). One row per date: how many stocks and how
// many index rows are saved for that day, and whether the daily sync is Completed, Pending, Error
// or Not Synced. Backend: algo.scanner scanner/sync_status.py → GET /scanner/sync_status?days=N
import { useCallback, useEffect, useMemo, useState } from "react";
import { Navigate } from "react-router";
import { CheckCircle2, ChevronLeft, ChevronRight, Clock, DownloadCloud, MinusCircle, RefreshCw, Search, XCircle } from "lucide-react";
import PageMeta from "../../components/common/PageMeta";
import { useAuth } from "../../context/AuthContext";
import { authFetch } from "../../utils/authGuard";
import { SCANNER_API_BASE } from "../../utils/scannerAccess";

type Status = "completed" | "pending" | "error" | "not_synced" | "holiday";
type Row = {
  date: string;
  stocks_synced: number;
  stocks_expected: number;
  index_synced: number;
  index_expected: number;
  status: Status;
  message: string;
};
type Overview = {
  as_of: string;
  running: boolean;
  expected_stocks: number;
  expected_index: number;
  summary: Record<"completed" | "pending" | "error" | "not_synced", number>;
  rows: Row[];
};

const STATUS: Record<Status, { label: string; cls: string; Icon: typeof Clock }> = {
  completed: { label: "Completed", cls: "bg-emerald-500/10 text-emerald-600", Icon: CheckCircle2 },
  pending: { label: "Pending", cls: "bg-amber-500/10 text-amber-600", Icon: Clock },
  error: { label: "Error", cls: "bg-red-500/10 text-red-500", Icon: XCircle },
  not_synced: { label: "Not synced", cls: "bg-slate-500/10 text-slate-500", Icon: MinusCircle },
  holiday: { label: "Holiday", cls: "bg-surface-alt text-muted", Icon: MinusCircle },
};

async function readError(res: Response) {
  try { const b = await res.json(); return typeof b?.detail === "string" ? b.detail : `HTTP ${res.status}`; } catch { return `HTTP ${res.status}`; }
}

// the table runs from the first date the scanner pages allow, up to today
const FIRST_DATE = "2019-01-01";
function daysSinceFirst() {
  return Math.ceil((Date.now() - new Date(`${FIRST_DATE}T00:00:00`).getTime()) / 86400000) + 1;
}
const PAGE_SIZES = [25, 50, 100, 200];

function dayName(iso: string) {
  return new Date(`${iso}T00:00:00`).toLocaleDateString("en-IN", { weekday: "short" });
}

export default function SyncStatus() {
  const { user } = useAuth();
  const [data, setData] = useState<Overview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [hideHolidays, setHideHolidays] = useState(true);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | Status>("all");
  const [pageSize, setPageSize] = useState(25);
  const [page, setPage] = useState(1);
  const [syncing, setSyncing] = useState(false);
  const [notice, setNotice] = useState("");

  const runSync = async (start: string, end: string) => {
    setSyncing(true);
    setError("");
    setNotice("");
    try {
      const res = await authFetch(`${SCANNER_API_BASE}/sync_status/run`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ start_date: start, end_date: end }),
      });
      if (!res.ok) throw new Error(await readError(res));
      setNotice(`Sync started for ${start === end ? start : `${start} to ${end}`}. This page refreshes while it runs.`);
      await load(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not start the sync");
    } finally {
      setSyncing(false);
    }
  };

  const load = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    setError("");
    try {
      const res = await authFetch(`${SCANNER_API_BASE}/sync_status?days=${daysSinceFirst()}`);
      if (!res.ok) throw new Error(await readError(res));
      setData(await res.json());
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load sync status");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);
  // while a sync is running, keep the table fresh
  useEffect(() => {
    if (!data?.running) return;
    const t = window.setInterval(() => void load(true), 15000);
    return () => window.clearInterval(t);
  }, [data?.running, load]);

  if (user && user.role !== "subadmin" && !user.is_admin) return <Navigate to="/dashboard" replace />;

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (data?.rows ?? []).filter((r) => {
      if (hideHolidays && r.status === "holiday") return false;
      if (statusFilter !== "all" && r.status !== statusFilter) return false;
      if (!q) return true;
      return `${r.date} ${dayName(r.date)} ${STATUS[r.status].label} ${r.message}`.toLowerCase().includes(q);
    });
  }, [data, hideHolidays, statusFilter, query]);
  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, pageCount);
  const rows = filtered.slice((safePage - 1) * pageSize, safePage * pageSize);
  // oldest to newest date that still needs data (holidays and today-before-evening are skipped by the API's status)
  const missing = (data?.rows ?? []).filter((r) => r.status === "error" || r.status === "not_synced").map((r) => r.date).sort();
  const missingEnd = missing[missing.length - 1] ?? "";
  const missingStart = (() => {
    if (!missingEnd) return "";
    const floor = new Date(`${missingEnd}T00:00:00`);
    floor.setDate(floor.getDate() - 59);
    const f = `${floor.getFullYear()}-${String(floor.getMonth() + 1).padStart(2, "0")}-${String(floor.getDate()).padStart(2, "0")}`;
    return missing[0] > f ? missing[0] : f;
  })();
  const canSync = !syncing && !data?.running;
  const chips: { key: keyof Overview["summary"]; label: string }[] = [
    { key: "completed", label: "Completed" },
    { key: "pending", label: "Pending" },
    { key: "error", label: "Error" },
    { key: "not_synced", label: "Not synced" },
  ];

  return (
    <>
      <PageMeta title="Scanner Sync Status | FinEdgeAlgo" description="Daily stock and index data sync status for finEdge Scanner" />
      <div className="mx-auto w-full max-w-6xl space-y-5 font-body">
        <div className="nx-fade-up flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="font-heading text-2xl font-extrabold tracking-tight text-heading">Scanner Sync Status</h1>
            <p className="text-[13px] text-muted">
              Is each day's stock and index data saved? The right-hand number is what a normal day had just before it, read from the data file EOD Score and Backtest use.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
              <input value={query} onChange={(e) => { setQuery(e.target.value); setPage(1); }} placeholder="Search date, day, status…" className="h-10 w-56 rounded-lg border border-border bg-card pl-9 pr-3 text-sm text-heading outline-none focus:border-primary" />
            </div>
            <select value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value as "all" | Status); setPage(1); }} className="h-10 rounded-lg border border-border bg-card px-3 text-sm text-heading outline-none focus:border-primary">
              <option value="all">All status</option>
              <option value="completed">Completed</option>
              <option value="pending">Pending</option>
              <option value="error">Error</option>
              <option value="not_synced">Not synced</option>
            </select>
            <label className="flex h-10 items-center gap-2 rounded-lg border border-border bg-card px-3 text-[13px] text-body">
              <input type="checkbox" checked={hideHolidays} onChange={(e) => { setHideHolidays(e.target.checked); setPage(1); }} />
              Hide weekends / holidays
            </label>
            <button
              type="button"
              onClick={() => void runSync(missingStart, missingEnd)}
              disabled={!canSync || missing.length === 0}
              title={missing.length ? `Sync ${missingStart} to ${missingEnd} (at most 60 days at a time)` : "Nothing is missing"}
              className="inline-flex h-10 items-center gap-2 rounded-lg border border-primary px-4 text-sm font-semibold text-primary transition hover:bg-primary/10 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <DownloadCloud className="size-4" /> Sync missing{missing.length ? ` (${missing.length})` : ""}
            </button>
            <button type="button" onClick={() => void load()} disabled={loading} className="inline-flex h-10 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-semibold text-white transition hover:opacity-90 disabled:opacity-60">
              <RefreshCw className={`size-4 ${loading ? "animate-spin" : ""}`} /> Refresh
            </button>
          </div>
        </div>

        {notice && !error && <div className="rounded-xl bg-emerald-500/10 px-4 py-2.5 text-[13px] text-emerald-600">{notice}</div>}
        {error && <div className="rounded-xl bg-red-500/10 px-4 py-2.5 text-[13px] text-red-500">{error}</div>}

        {data && (
          <div className="flex flex-wrap gap-2">
            {chips.map((c) => {
              const s = STATUS[c.key];
              return (
                <span key={c.key} className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[12px] font-semibold ${s.cls}`}>
                  <s.Icon className="size-3.5" /> {c.label}: {data.summary[c.key]}
                </span>
              );
            })}
            {data.running && <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-3 py-1 text-[12px] font-semibold text-primary"><RefreshCw className="size-3.5 animate-spin" /> Sync running</span>}
          </div>
        )}

        <div className="overflow-x-auto rounded-xl border border-border bg-card">
          <table className="w-full min-w-[760px] text-[13px]">
            <thead>
              <tr className="bg-primary text-left text-[12px] font-bold uppercase tracking-[0.06em] text-white dark:bg-primary/85">
                <th className="px-5 py-2.5">Date</th>
                <th className="px-3 py-2.5">Stocks synced</th>
                <th className="px-3 py-2.5">Index synced</th>
                <th className="px-3 py-2.5">Status</th>
                <th className="px-3 py-2.5">Note</th>
                <th className="px-5 py-2.5 text-right">Sync</th>
              </tr>
            </thead>
            <tbody>
              {loading && !data && <tr><td colSpan={6} className="px-5 py-10 text-center text-muted">Loading…</td></tr>}
              {!loading && rows.length === 0 && !error && <tr><td colSpan={6} className="px-5 py-10 text-center text-muted">No dates match.</td></tr>}
              {rows.map((r) => {
                const s = STATUS[r.status];
                const muted = r.status === "holiday";
                return (
                  <tr key={r.date} className="border-t border-border">
                    <td className="px-5 py-3 font-semibold text-heading">{r.date} <span className="ml-1 text-[12px] font-normal text-muted">{dayName(r.date)}</span></td>
                    <td className="px-3 py-3 tabular-nums text-body">{muted ? "—" : <><b className="text-heading">{r.stocks_synced}</b> / {r.stocks_expected}</>}</td>
                    <td className="px-3 py-3 tabular-nums text-body">{muted ? "—" : <><b className="text-heading">{r.index_synced}</b> / {r.index_expected}</>}</td>
                    <td className="px-3 py-3">
                      <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[12px] font-semibold ${s.cls}`}><s.Icon className="size-3.5" /> {s.label}</span>
                    </td>
                    <td className="px-3 py-3 text-muted">{r.message}</td>
                    <td className="px-5 py-3 text-right">
                      {r.status !== "holiday" && r.status !== "completed" && (
                        <button type="button" disabled={!canSync} onClick={() => void runSync(r.date, r.date)} className="rounded-lg border border-border px-3 py-1 text-[12px] font-semibold text-primary transition hover:border-primary disabled:cursor-not-allowed disabled:opacity-50">Sync</button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {data && filtered.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 text-[13px] text-body">
            <span>Showing {(safePage - 1) * pageSize + 1}–{Math.min(safePage * pageSize, filtered.length)} of {filtered.length} dates</span>
            <div className="flex items-center gap-2">
              <select value={pageSize} onChange={(e) => { setPageSize(Number(e.target.value)); setPage(1); }} className="h-9 rounded-lg border border-border bg-card px-2 text-sm text-heading outline-none focus:border-primary">
                {PAGE_SIZES.map((n) => <option key={n} value={n}>{n} / page</option>)}
              </select>
              <button type="button" disabled={safePage <= 1} onClick={() => setPage(safePage - 1)} className="inline-flex size-9 items-center justify-center rounded-lg border border-border bg-card disabled:opacity-40"><ChevronLeft className="size-4" /></button>
              <span className="tabular-nums">Page {safePage} / {pageCount}</span>
              <button type="button" disabled={safePage >= pageCount} onClick={() => setPage(safePage + 1)} className="inline-flex size-9 items-center justify-center rounded-lg border border-border bg-card disabled:opacity-40"><ChevronRight className="size-4" /></button>
            </div>
          </div>
        )}
        {data && <p className="text-[12px] text-muted">As of {new Date(data.as_of).toLocaleString("en-IN")}. A day is Completed when at least 95% of stocks and every index are saved. The daily sync runs at 6 PM IST (retries every 30 min until 10 PM), so today stays Pending until then. Sync pulls the official NSE end-of-day file.</p>}
      </div>
    </>
  );
}
