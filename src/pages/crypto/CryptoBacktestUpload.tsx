// CryptoBacktestUpload.tsx
// ───────────────────────
// Crypto → Backtest Upload. Daily upload of the AlgoTest crypto portfolio backtest
// response (GET api.algotest.in/backtest_portfolio/<id>, saved as .json). The backend
// (algo-2_0 routers/crypto_backtest.py) merges it into Mongo: trades already stored are
// skipped, so only the days after the last stored date get added. "Replace all" wipes
// the stored trades first (use when AlgoTest was re-run with different settings).
// Crypto → Strategy Backtest reads the stored data.
import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import PageMeta from "../../components/common/PageMeta";
import { authFetch } from "../../utils/authGuard";

const ALGO2_API_BASE = ((import.meta.env.VITE_ALGO2_API_BASE_URL as string) || "http://localhost:8010").replace(/\/+$/, "");
const STATUS_URL = `${ALGO2_API_BASE}/crypto/backtest/status`;
const UPLOAD_URL = `${ALGO2_API_BASE}/crypto/backtest/upload`;
const SYNC_URL = `${ALGO2_API_BASE}/crypto/backtest/sync`;

type SyncState = {
  portfolio_id: string;
  enabled: boolean;
  run_at: string;
  last_run_date: string | null;
  last_run_at: string | null;
  last_status: "running" | "success" | "failed" | null;
  last_error: string;
  last_summary: UploadSummary | null;
  running: boolean;
};

type UploadSummary = {
  mode: "append" | "replace";
  filename: string;
  strategies: number;
  rows_in_file: number;
  added: number;
  skipped: number;
  last_date_before: string | null;
  last_date_after: string | null;
  dates_added: { date: string; trades: number }[];
  new_strategies: string[];
  uploaded_at: string;
  uploaded_by?: string;
};
type Status = {
  first_date: string | null;
  last_date: string | null;
  trades: number;
  strategies: number;
  can_manage: boolean;
  uploads: UploadSummary[];
};

const cardCls = "nx-fade-up rounded-xl border border-border bg-card p-5 shadow-[0_1px_2px_rgba(16,24,40,0.05)]";

function fmtDate(iso: string | null | undefined) {
  if (!iso) return "—";
  const d = new Date(`${iso}T00:00:00`);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
}

function fmtDateTime(iso: string) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? iso
    : d.toLocaleString("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

function nextDay(iso: string | null) {
  if (!iso) return null;
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

function fmtSize(bytes: number) {
  return bytes > 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.ceil(bytes / 1024)} KB`;
}

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="nx-stat-card rounded-xl border border-border bg-card p-4 shadow-[0_1px_2px_rgba(16,24,40,0.05)]">
      <div className="text-[12px] font-semibold uppercase tracking-wide text-muted">{label}</div>
      <div className="mt-1.5 font-heading text-[22px] font-bold tabular-nums text-heading">{value}</div>
      {sub && <div className="mt-0.5 text-[12px] text-muted">{sub}</div>}
    </div>
  );
}

function AutoSyncCard({ onSynced }: { onSynced: () => void }) {
  const [sync, setSync] = useState<SyncState | null>(null);
  const [form, setForm] = useState({ portfolio_id: "", enabled: true, run_at: "22:00" });
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const wasRunning = useRef(false);

  const load = useCallback(async () => {
    try {
      const r = await authFetch(SYNC_URL);
      const body = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(body?.detail || `HTTP ${r.status}`);
      const s = body as SyncState;
      setSync(s);
      if (wasRunning.current && !s.running) onSynced();
      wasRunning.current = s.running;
      return s;
    } catch (e) {
      setMsg({ ok: false, text: String((e as Error)?.message || e) });
      return null;
    }
  }, [onSynced]);

  useEffect(() => {
    void load().then((s) => s && setForm({ portfolio_id: s.portfolio_id, enabled: s.enabled, run_at: s.run_at }));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // poll while a sync is running
  useEffect(() => {
    if (!sync?.running) return;
    const t = window.setInterval(() => void load(), 3000);
    return () => window.clearInterval(t);
  }, [sync?.running, load]);

  const save = async () => {
    setSaving(true);
    setMsg(null);
    try {
      const r = await authFetch(`${SYNC_URL}/config`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      const body = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(body?.detail || `HTTP ${r.status}`);
      setSync(body as SyncState);
      setMsg({ ok: true, text: "Saved" });
    } catch (e) {
      setMsg({ ok: false, text: String((e as Error)?.message || e) });
    } finally {
      setSaving(false);
    }
  };

  const runNow = async () => {
    setMsg(null);
    try {
      const r = await authFetch(`${SYNC_URL}/run`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
      const body = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(body?.detail || `HTTP ${r.status}`);
      wasRunning.current = true;
      setSync((s) => (s ? { ...s, running: true, last_status: "running" } : s));
    } catch (e) {
      setMsg({ ok: false, text: String((e as Error)?.message || e) });
    }
  };

  const dirty = sync && (form.portfolio_id !== sync.portfolio_id || form.enabled !== sync.enabled || form.run_at !== sync.run_at);
  const st = sync?.running ? "running" : sync?.last_status;

  return (
    <div className={cardCls}>
      <div className="nx-section-head mb-4">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" className="h-[18px] w-[18px]">
            <path d="M21 12a9 9 0 1 1-3-6.7L21 8M21 3v5h-5" />
          </svg>
        </span>
        <div>
          <div className="font-heading text-[17px] font-bold text-heading">AlgoTest auto sync</div>
          <div className="text-[12px] text-muted">
            Runs the AlgoTest portfolio backtest every day (last stored date → today) and imports it. On failure it retries once, then sends a Telegram alert.
          </div>
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-[1fr_140px_auto] md:items-end">
        <label className="block text-[12px] font-semibold text-muted">
          AlgoTest portfolio ID
          <input
            value={form.portfolio_id}
            onChange={(e) => setForm((f) => ({ ...f, portfolio_id: e.target.value.trim() }))}
            className="mt-1 h-10 w-full rounded-lg border border-border bg-card px-3 font-mono text-[13px] text-heading outline-none focus:border-primary"
            placeholder="6b02d87fb4ea17f85053b8ca"
          />
        </label>
        <label className="block text-[12px] font-semibold text-muted">
          Daily at (IST)
          <input
            type="time"
            value={form.run_at}
            onChange={(e) => setForm((f) => ({ ...f, run_at: e.target.value }))}
            className="mt-1 h-10 w-full rounded-lg border border-border bg-card px-3 text-[13px] text-heading outline-none focus:border-primary"
          />
        </label>
        <label className="flex h-10 cursor-pointer items-center gap-2 text-[13px] font-semibold text-heading">
          <input type="checkbox" checked={form.enabled} onChange={(e) => setForm((f) => ({ ...f, enabled: e.target.checked }))} className="h-4 w-4 accent-[var(--color-primary,#465fff)]" />
          Enabled
        </label>
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <div className="text-[12.5px]">
          {st === "running" && (
            <span className="inline-flex items-center gap-2 font-semibold text-primary">
              <span className="inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-primary border-t-transparent" />
              Syncing from AlgoTest…
            </span>
          )}
          {st === "success" && sync?.last_summary && (
            <span className="text-body">
              <span className="font-semibold text-green-600 dark:text-green-400">✓ Last sync {sync.last_run_at ? fmtDateTime(sync.last_run_at) : ""}</span> · +
              {sync.last_summary.added.toLocaleString("en-IN")} trades · data up to {fmtDate(sync.last_summary.last_date_after)}
            </span>
          )}
          {st === "failed" && (
            <span className="text-red-500">
              <span className="font-semibold">✕ Last sync failed {sync?.last_run_at ? fmtDateTime(sync.last_run_at) : ""}:</span> {sync?.last_error}
            </span>
          )}
          {!st && <span className="text-muted">Not synced yet</span>}
        </div>
        <div className="flex gap-2">
          <button type="button" disabled={!dirty || saving || !form.portfolio_id} onClick={save} className="nx-btn nx-btn-outline h-10 px-5 text-[13px]">
            {saving ? "Saving…" : "Save"}
          </button>
          <button type="button" disabled={!sync || sync.running || !!dirty} onClick={runNow} className="nx-btn nx-btn-primary h-10 px-5 text-[13px]" title={dirty ? "Save first" : ""}>
            Sync now
          </button>
        </div>
      </div>
      {msg && <div className={`mt-3 text-[12.5px] ${msg.ok ? "text-green-600" : "text-red-500"}`}>{msg.text}</div>}
    </div>
  );
}

export default function CryptoBacktestUpload() {
  const [status, setStatus] = useState<Status | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [mode, setMode] = useState<"append" | "replace">("append");
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [result, setResult] = useState<UploadSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const loadStatus = useCallback(async () => {
    try {
      const r = await authFetch(STATUS_URL);
      if (!r.ok) throw new Error((await r.json().catch(() => ({})))?.detail || `HTTP ${r.status}`);
      setStatus(await r.json());
      setStatusError(null);
    } catch (e) {
      setStatusError(String((e as Error)?.message || e));
    }
  }, []);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  const pick = (f: File | null | undefined) => {
    setResult(null);
    setError(null);
    if (!f) return;
    if (!/\.json$/i.test(f.name) && f.type !== "application/json") {
      setError("Please choose the AlgoTest backtest .json file");
      return;
    }
    setFile(f);
  };

  const upload = async () => {
    if (!file) return;
    if (mode === "replace" && !window.confirm("Replace all stored backtest trades with this file?")) return;
    setUploading(true);
    setError(null);
    setResult(null);
    try {
      const form = new FormData();
      form.append("file", file);
      form.append("mode", mode);
      const r = await authFetch(UPLOAD_URL, { method: "POST", body: form });
      const body = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(body?.detail || `HTTP ${r.status}`);
      setResult(body as UploadSummary);
      setFile(null);
      if (inputRef.current) inputRef.current.value = "";
      void loadStatus();
    } catch (e) {
      setError(String((e as Error)?.message || e));
    } finally {
      setUploading(false);
    }
  };

  const expected = nextDay(status?.last_date ?? null);

  if (status && !status.can_manage) {
    return (
      <>
        <PageMeta title="Crypto Backtest Upload" description="Upload the daily AlgoTest crypto backtest" />
        <div className={`${cardCls} font-body text-center text-body`}>
          <div className="font-heading text-[17px] font-bold text-heading">Sub-admin only</div>
          <div className="mt-1 text-[13px] text-muted">Backtest uploads are managed by your sub-admin. Data is up to {fmtDate(status.last_date)}.</div>
          <Link to="/crypto/strategy-backtest" className="nx-btn nx-btn-outline mt-4 h-10 px-5 text-[13px]">
            View Strategy Backtest →
          </Link>
        </div>
      </>
    );
  }

  return (
    <>
      <PageMeta title="Crypto Backtest Upload" description="Upload the daily AlgoTest crypto backtest" />
      <div className="space-y-5 font-body text-body">
        <div className="nx-fade-up flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="font-heading text-2xl font-extrabold tracking-tight text-heading">Backtest Upload</h1>
            <div className="mt-1 text-[13px] text-muted">
              Upload the AlgoTest backtest JSON every day — only the days after the last stored date are added.
            </div>
          </div>
          <Link to="/crypto/strategy-backtest" className="nx-btn nx-btn-outline h-10 px-5 text-[13px]">
            View Strategy Backtest →
          </Link>
        </div>

        {statusError && (
          <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-[13px] text-red-500">
            Couldn't read stored data: {statusError}
          </div>
        )}

        {/* Stored data */}
        <div className="nx-stagger grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Stat label="Data up to" value={fmtDate(status?.last_date)} sub={expected ? `Next upload adds ${fmtDate(expected)} onwards` : "No data yet"} />
          <Stat label="Data from" value={fmtDate(status?.first_date)} />
          <Stat label="Trades stored" value={status ? status.trades.toLocaleString("en-IN") : "—"} />
          <Stat label="Strategies" value={status ? String(status.strategies) : "—"} />
        </div>

        <AutoSyncCard onSynced={loadStatus} />

        {/* Upload */}
        <div className={cardCls}>
          <div className="nx-section-head mb-4">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" className="h-[18px] w-[18px]">
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12" />
              </svg>
            </span>
            <div>
              <div className="font-heading text-[17px] font-bold text-heading">Upload AlgoTest backtest</div>
              <div className="text-[12px] text-muted">The JSON returned by AlgoTest's backtest_portfolio API</div>
            </div>
          </div>

          <div
            role="button"
            tabIndex={0}
            onClick={() => inputRef.current?.click()}
            onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && inputRef.current?.click()}
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              pick(e.dataTransfer.files?.[0]);
            }}
            className={`flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed px-6 py-10 text-center transition ${
              dragging ? "border-primary bg-primary/5" : "border-border bg-surface-alt/40 hover:border-primary/60 hover:bg-primary/5"
            }`}
          >
            <input ref={inputRef} type="file" accept=".json,application/json" className="hidden" onChange={(e) => pick(e.target.files?.[0])} />
            <span className="flex h-12 w-12 items-center justify-center rounded-full bg-primary/10 text-primary">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className="h-6 w-6">
                <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                <path d="M14 2v6h6M12 18v-6M9 15l3-3 3 3" />
              </svg>
            </span>
            {file ? (
              <>
                <div className="font-semibold text-heading">{file.name}</div>
                <div className="text-[12px] text-muted">{fmtSize(file.size)} · click to choose another file</div>
              </>
            ) : (
              <>
                <div className="font-semibold text-heading">Drop the backtest .json here, or click to choose</div>
                <div className="text-[12px] text-muted">e.g. algo-crypto-backtest.json · up to 64 MB</div>
              </>
            )}
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-4">
            <div className="inline-flex h-10 items-center rounded-full border border-border bg-surface-alt/60 p-1 text-[13px] font-semibold">
              {(
                [
                  ["append", "Add new days"],
                  ["replace", "Replace all"],
                ] as const
              ).map(([m, label]) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setMode(m)}
                  className={`rounded-full px-4 py-1.5 transition ${
                    mode === m ? (m === "replace" ? "bg-red-500 text-white" : "bg-primary text-white") : "text-body hover:text-primary"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <button type="button" disabled={!file || uploading} onClick={upload} className="nx-btn nx-btn-primary h-10 px-6 text-[13px]">
              {uploading ? (
                <>
                  <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
                  Uploading…
                </>
              ) : (
                "Upload"
              )}
            </button>
          </div>
          <div className="mt-2 text-[12px] text-muted">
            {mode === "append"
              ? "Trades already stored are skipped, so re-uploading a longer file only adds what's new."
              : "Deletes every stored trade, then loads this file. Use only if AlgoTest was re-run with different settings."}
          </div>

          {error && <div className="mt-4 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-[13px] text-red-500">{error}</div>}

          {result && (
            <div className="nx-fade-up mt-4 rounded-xl border border-green-500/30 bg-green-500/5 p-4 text-[13px]">
              <div className="font-semibold text-heading">
                {result.added > 0 ? `✅ Added ${result.added.toLocaleString("en-IN")} trades` : "No new trades — everything in this file is already stored"}
              </div>
              <div className="mt-1 text-body">
                {result.rows_in_file.toLocaleString("en-IN")} trades in file · {result.skipped.toLocaleString("en-IN")} already stored · data now up to{" "}
                <span className="font-semibold text-heading">{fmtDate(result.last_date_after)}</span>
                {result.last_date_before && <> (was {fmtDate(result.last_date_before)})</>}
              </div>
              {result.dates_added.length > 0 && (
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {result.dates_added.slice(-31).map((d) => (
                    <span key={d.date} className="rounded-full bg-primary/10 px-2.5 py-0.5 text-[12px] font-semibold text-primary">
                      {fmtDate(d.date)} · {d.trades}
                    </span>
                  ))}
                  {result.dates_added.length > 31 && (
                    <span className="px-1 text-[12px] text-muted">+{result.dates_added.length - 31} earlier days</span>
                  )}
                </div>
              )}
              {result.new_strategies.length > 0 && (
                <div className="mt-2 text-[12px] text-amber-600">
                  {result.new_strategies.length} new strateg{result.new_strategies.length === 1 ? "y" : "ies"} added with default settings
                  (on, 1×, every day) — adjust them on Strategy Backtest.
                </div>
              )}
            </div>
          )}
        </div>

        {/* History */}
        <div className={cardCls}>
          <div className="mb-3 font-heading text-[17px] font-bold text-heading">Upload history</div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] border-separate border-spacing-0 text-[13px]">
              <thead>
                <tr>
                  {["Uploaded", "File", "Mode", "Added", "Skipped", "Data up to", "By"].map((h, i, all) => (
                    <th
                      key={h}
                      className={`bg-surface-alt px-3 py-2.5 text-left text-[11px] font-bold uppercase tracking-wide text-body ${
                        i === 0 ? "rounded-l-xl" : ""
                      } ${i === all.length - 1 ? "rounded-r-xl" : ""}`}
                    >
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {(status?.uploads || []).map((u, i) => (
                  <tr key={`${u.uploaded_at}-${i}`} className="transition-colors hover:bg-surface-alt/50">
                    <td className="border-b border-border px-3 py-2.5 text-heading">{fmtDateTime(u.uploaded_at)}</td>
                    <td className="max-w-[260px] truncate border-b border-border px-3 py-2.5" title={u.filename}>
                      {u.filename || "—"}
                    </td>
                    <td className="border-b border-border px-3 py-2.5">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11.5px] font-semibold ${
                          u.mode === "replace" ? "bg-red-500/10 text-red-500" : "bg-primary/10 text-primary"
                        }`}
                      >
                        {u.mode === "replace" ? "Replace" : "Add"}
                      </span>
                    </td>
                    <td className="border-b border-border px-3 py-2.5 font-semibold tabular-nums text-green-600 dark:text-green-400">
                      +{u.added.toLocaleString("en-IN")}
                    </td>
                    <td className="border-b border-border px-3 py-2.5 tabular-nums text-muted">{u.skipped.toLocaleString("en-IN")}</td>
                    <td className="border-b border-border px-3 py-2.5 text-heading">{fmtDate(u.last_date_after)}</td>
                    <td className="border-b border-border px-3 py-2.5 text-muted">{u.uploaded_by || "—"}</td>
                  </tr>
                ))}
                {!status?.uploads?.length && (
                  <tr>
                    <td colSpan={7} className="px-3 py-6 text-center text-muted">
                      No uploads yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </>
  );
}
