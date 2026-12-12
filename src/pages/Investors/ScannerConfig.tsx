// ScannerConfig.tsx
// ─────────────────
// Investors → finEdge Scanner Config (admin / sub-admin). Global switches for finEdge Scanner access,
// plus each investor's own switch and daily credits. Backend: algo.scanner scanner/credits.py
//   GET/PUT /scanner/access/settings      {daily_credits, investor_scanner_enabled}
//   GET     /scanner/access/users          investors this login manages (+ used today)
//   PUT     /scanner/access/users/{id}     {scanner_enabled?, daily_credits?, clear_daily_credits?}
// Rules (enforced by the API): an investor sees the scanner only when the global switch AND their own
// are on; daily credits = the higher of the global figure and the investor's own; 1 credit per
// backtest; counts reset at 12:00 AM IST; admins are unlimited.
import { useCallback, useEffect, useMemo, useState } from "react";
import { Navigate } from "react-router";
import { Coins, Info, Save, ScanSearch, Search, ShieldCheck, UserCog, Users } from "lucide-react";
import PageMeta from "../../components/common/PageMeta";
import { useAuth } from "../../context/AuthContext";
import { authFetch } from "../../utils/authGuard";
import { SCANNER_API_BASE } from "../../utils/scannerAccess";

const ALGO2 = ((import.meta.env.VITE_ALGO2_API_BASE_URL as string) || "http://localhost:8010").replace(/\/+$/, "");

type Settings = { daily_credits: number; investor_scanner_enabled: boolean };
type UserAccess = { user_id: string; scanner_enabled: boolean; scanner_daily_credits: number | null; effective_daily_credits: number; used_today: number };
// a sub-admin's credits (admin only): they always see the scanner, only the daily figure is theirs
type SubAdmin = UserAccess & { name: string; mobile: string; is_active: boolean; investor_count: number };
type Investor = { id: string; name: string; mobile: string; is_active: boolean; created_by_name?: string; created_by_mobile?: string };

async function readError(res: Response) {
  try { const b = await res.json(); return typeof b?.detail === "string" ? b.detail : `HTTP ${res.status}`; } catch { return `HTTP ${res.status}`; }
}

function Switch({ checked, onChange, disabled, label }: { checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition disabled:cursor-not-allowed disabled:opacity-50 ${checked ? "bg-primary" : "bg-surface-alt ring-1 ring-inset ring-border"}`}
    >
      <span className={`inline-block size-5 rounded-full bg-white shadow transition ${checked ? "translate-x-[22px]" : "translate-x-0.5"}`} />
    </button>
  );
}

const inputCls = "h-10 w-full rounded-lg border border-border bg-card px-3 text-sm text-heading outline-none transition hover:border-primary/50 focus:border-primary focus:ring-4 focus:ring-primary/15";

export default function ScannerConfig() {
  const { user } = useAuth();
  const [settings, setSettings] = useState<Settings | null>(null);
  const [draft, setDraft] = useState<Settings | null>(null);
  const [rows, setRows] = useState<Array<Investor & UserAccess>>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");
  const [saving, setSaving] = useState(false);
  const [busyRow, setBusyRow] = useState("");
  const [creditEdit, setCreditEdit] = useState<Record<string, string>>({});
  const [query, setQuery] = useState("");
  const [showAll, setShowAll] = useState(false); // admin: every sub-admin's investors
  const [subadmins, setSubadmins] = useState<SubAdmin[]>([]);
  const [isAdminView, setIsAdminView] = useState(false);
  const [tab, setTab] = useState<"investors" | "subadmins">("investors");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [acc, inv] = await Promise.all([authFetch(`${SCANNER_API_BASE}/access/users`), authFetch(`${ALGO2}/algo/investors`)]);
      if (!acc.ok) throw new Error(await readError(acc));
      if (!inv.ok) throw new Error(await readError(inv));
      const a = (await acc.json()) as { settings: Settings; users: UserAccess[]; subadmins?: SubAdmin[]; is_admin?: boolean };
      setSubadmins(a.subadmins ?? []);
      setIsAdminView(Boolean(a.is_admin));
      const invJson = await inv.json();
      const investors = (invJson.investors ?? []) as Investor[];
      setShowAll(Boolean(invJson.all));
      const byId = new Map(a.users.map((u) => [u.user_id, u]));
      setSettings(a.settings);
      setDraft({ daily_credits: a.settings.daily_credits, investor_scanner_enabled: a.settings.investor_scanner_enabled });
      setRows(investors.map((i) => ({
        ...i,
        ...(byId.get(i.id) ?? { user_id: i.id, scanner_enabled: false, scanner_daily_credits: null, effective_daily_credits: a.settings.daily_credits, used_today: 0 }),
      })));
      setCreditEdit({});
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const shown = useMemo(
    () => rows.filter((r) => !query || `${r.name} ${r.mobile} ${r.created_by_name ?? ""} ${r.created_by_mobile ?? ""}`.toLowerCase().includes(query.toLowerCase())),
    [rows, query],
  );
  const shownSubadmins = useMemo(
    () => subadmins.filter((r) => !query || `${r.name} ${r.mobile}`.toLowerCase().includes(query.toLowerCase())),
    [subadmins, query],
  );

  if (user && user.role !== "subadmin" && !user.is_admin) return <Navigate to="/dashboard" replace />;

  const dirty = !!settings && !!draft && (settings.daily_credits !== draft.daily_credits || settings.investor_scanner_enabled !== draft.investor_scanner_enabled);
  const creditsValid = !!draft && Number.isInteger(draft.daily_credits) && draft.daily_credits >= 0;

  const saveSettings = async () => {
    if (!draft) return;
    setSaving(true);
    setError("");
    setSaved("");
    try {
      const res = await authFetch(`${SCANNER_API_BASE}/access/settings`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(draft),
      });
      if (!res.ok) throw new Error(await readError(res));
      setSaved("Settings saved.");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  const updateRow = async (id: string, body: Record<string, unknown>) => {
    setBusyRow(id);
    setError("");
    try {
      const res = await authFetch(`${SCANNER_API_BASE}/access/users/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) throw new Error(await readError(res));
      const u = (await res.json()) as UserAccess;
      setRows((rs) => rs.map((r) => (r.id === id ? { ...r, ...u } : r)));
      setSubadmins((rs) => rs.map((r) => (r.user_id === id ? { ...r, ...u } : r)));
      setCreditEdit((c) => { const n = { ...c }; delete n[id]; return n; });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusyRow("");
    }
  };

  const saveCredits = (id: string) => {
    const raw = (creditEdit[id] ?? "").trim();
    if (raw === "") return updateRow(id, { clear_daily_credits: true });
    const n = Number(raw);
    if (!Number.isInteger(n) || n < 0) { setError("Daily credits must be a whole number (0 or more)."); return; }
    return updateRow(id, { daily_credits: n });
  };

  const enabledCount = rows.filter((r) => r.scanner_enabled).length;

  return (
    <>
      <PageMeta title="finEdge Scanner Config | FinEdgeAlgo" description="finEdge Scanner access and daily backtest credits for investors" />
      <div className="mx-auto w-full max-w-6xl space-y-5 font-body">
        <div className="nx-fade-up">
          <h1 className="font-heading text-2xl font-extrabold tracking-tight text-heading">finEdge Scanner Config</h1>
          <p className="text-[13px] text-muted">Decide which investors can use finEdge Scanner and how many backtests they can run each day.</p>
        </div>

        {error && <div className="rounded-xl bg-red-500/10 px-4 py-2.5 text-[13px] text-red-500">{error}</div>}
        {saved && !error && <div className="rounded-xl bg-emerald-500/10 px-4 py-2.5 text-[13px] text-emerald-600">{saved}</div>}

        {/* global */}
        <section className="nx-fade-up rounded-xl border border-border bg-card p-5 shadow-[0_1px_2px_rgba(16,24,40,0.05)]">
          <div className="mb-4 flex items-center gap-3">
            <span className="flex size-9 items-center justify-center rounded-lg bg-primary/10 text-primary"><ShieldCheck className="size-[18px]" aria-hidden="true" /></span>
            <div>
              <h2 className="font-heading text-[16px] font-bold text-heading">For everyone</h2>
              <p className="text-[12px] text-muted">Applies to all investors (and the credits to every user except admins).</p>
            </div>
          </div>
          {loading || !draft ? (
            <p className="py-6 text-center text-[13px] text-muted">Loading…</p>
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              <div className="flex items-start justify-between gap-4 rounded-xl border border-border p-4">
                <div>
                  <div className="flex items-center gap-2 font-semibold text-heading"><ScanSearch className="size-4 text-primary" aria-hidden="true" /> Show finEdge Scanner to investors</div>
                  <p className="mt-1 text-[12.5px] text-muted">Master switch. When off, no investor sees the scanner, even if it is on in their own settings.</p>
                </div>
                <Switch label="Show finEdge Scanner to investors" checked={draft.investor_scanner_enabled} onChange={(v) => setDraft({ ...draft, investor_scanner_enabled: v })} />
              </div>
              <div className="rounded-xl border border-border p-4">
                <div className="flex items-center gap-2 font-semibold text-heading"><Coins className="size-4 text-primary" aria-hidden="true" /> Daily backtest credits</div>
                <p className="mt-1 text-[12.5px] text-muted">Each backtest uses 1 credit. Counts reset every day at 12:00 AM IST.</p>
                <div className="mt-3 flex items-center gap-2">
                  <input
                    className={`${inputCls} max-w-[140px]`}
                    inputMode="numeric"
                    value={String(draft.daily_credits)}
                    onChange={(e) => setDraft({ ...draft, daily_credits: e.target.value === "" ? 0 : Number(e.target.value.replace(/\D/g, "")) })}
                    aria-label="Daily backtest credits"
                  />
                  <span className="text-[12.5px] text-muted">credits / user / day</span>
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3 md:col-span-2">
                <p className="flex items-start gap-1.5 text-[12px] text-muted">
                  <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                  An investor gets the higher of this figure and their own daily credits. Admins are never limited.
                </p>
                <button
                  type="button"
                  onClick={saveSettings}
                  disabled={!dirty || !creditsValid || saving}
                  className="inline-flex h-10 items-center gap-2 rounded-lg bg-primary px-5 text-[13px] font-semibold text-white transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Save className="size-4" aria-hidden="true" /> {saving ? "Saving…" : "Save settings"}
                </button>
              </div>
            </div>
          )}
        </section>

        {/* per investor */}
        <section className="nx-fade-up overflow-hidden rounded-xl border border-border bg-card shadow-[0_1px_2px_rgba(16,24,40,0.05)]">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-3">
            {isAdminView ? (
              <div className="inline-flex rounded-lg border border-border bg-surface p-0.5" role="tablist" aria-label="Who">
                {([["investors", `Investors`, rows.length, Users], ["subadmins", `Sub-admins`, subadmins.length, UserCog]] as const).map(([v, label, n, Icon]) => (
                  <button
                    key={v}
                    type="button"
                    role="tab"
                    aria-selected={tab === v}
                    onClick={() => { setTab(v); setQuery(""); }}
                    className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 text-[13px] font-semibold transition ${
                      tab === v ? "bg-primary text-white shadow-[0_6px_14px_-8px_rgb(var(--nx-primary-rgb)/0.9)]" : "text-muted hover:text-heading"
                    }`}
                  >
                    <Icon className="size-4" aria-hidden="true" /> {label}
                    <span className={`rounded-full px-1.5 text-[11px] ${tab === v ? "bg-white/20" : "bg-surface-alt"}`}>{n}</span>
                  </button>
                ))}
              </div>
            ) : (
              <span className="flex items-center gap-2 font-heading text-[15px] font-bold text-heading">
                <Users className="size-4 text-primary" aria-hidden="true" /> Per investor
                <span className="rounded-full bg-surface-alt px-2 py-0.5 text-[11px] text-body">{enabledCount}/{rows.length} enabled</span>
              </span>
            )}
            <label className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden="true" />
              <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search name or mobile"
                className="h-9 w-60 rounded-full border border-border bg-surface-alt/50 pl-9 pr-4 text-[13px] text-heading focus:border-primary focus:outline-none" />
            </label>
          </div>
          {tab === "subadmins" && isAdminView ? (
            <>
              <p className="mx-5 mt-4 flex items-start gap-1.5 text-[12.5px] text-muted">
                <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                Sub-admins always see finEdge Scanner. Give one of them more backtests a day by setting their own figure — they get the higher of it and the global {settings?.daily_credits ?? 20}. Only an admin can change this.
              </p>
              <div className="mt-3 overflow-x-auto">
                <table className="w-full min-w-[760px] text-[13px]">
                  <thead>
                    <tr className="bg-primary text-left text-[12px] font-bold uppercase tracking-[0.06em] text-white dark:bg-primary/85">
                      <th className="px-5 py-2.5">Sub-admin</th>
                      <th className="px-3 py-2.5">Investors</th>
                      <th className="px-3 py-2.5">Own daily credits</th>
                      <th className="px-3 py-2.5">Gets per day</th>
                      <th className="px-5 py-2.5 text-right">Used today</th>
                    </tr>
                  </thead>
                  <tbody>
                    {loading && <tr><td colSpan={5} className="px-5 py-10 text-center text-muted">Loading…</td></tr>}
                    {!loading && shownSubadmins.length === 0 && <tr><td colSpan={5} className="px-5 py-10 text-center text-muted">{subadmins.length ? "No match." : "No sub-admins yet."}</td></tr>}
                    {shownSubadmins.map((r, i) => {
                      const id = r.user_id;
                      const edit = creditEdit[id];
                      const editing = edit !== undefined && edit !== (r.scanner_daily_credits === null ? "" : String(r.scanner_daily_credits));
                      return (
                        <tr key={id} className={`border-b border-border/60 ${i % 2 ? "bg-surface dark:bg-white/[0.03]" : "bg-card"}`}>
                          <td className="px-5 py-3">
                            <div className="font-semibold text-heading">{r.name || "—"}</div>
                            <div className="text-[12px] tabular-nums text-muted">{r.mobile}{!r.is_active ? " · login disabled" : ""}</div>
                          </td>
                          <td className="px-3 py-3 tabular-nums text-body">{r.investor_count}</td>
                          <td className="px-3 py-3">
                            <div className="flex items-center gap-2">
                              <input
                                className={`${inputCls} h-9 w-[110px]`}
                                inputMode="numeric"
                                placeholder={`Global (${settings?.daily_credits ?? "-"})`}
                                value={edit ?? (r.scanner_daily_credits === null ? "" : String(r.scanner_daily_credits))}
                                onChange={(e) => setCreditEdit((c) => ({ ...c, [id]: e.target.value.replace(/\D/g, "") }))}
                                aria-label={`Daily credits for ${r.name}`}
                              />
                              {editing ? (
                                <button type="button" disabled={busyRow === id} onClick={() => saveCredits(id)}
                                  className="inline-flex h-9 items-center rounded-lg bg-primary px-3 text-[12px] font-semibold text-white disabled:opacity-50">Save</button>
                              ) : null}
                            </div>
                          </td>
                          <td className="px-3 py-3 font-heading font-bold tabular-nums text-heading">{r.effective_daily_credits}</td>
                          <td className="px-5 py-3 text-right tabular-nums">
                            <span className={r.used_today >= r.effective_daily_credits ? "font-semibold text-red-500" : "text-body"}>{r.used_today}</span>
                            <span className="text-muted"> / {r.effective_daily_credits}</span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          ) : (
          <>
          {settings && !settings.investor_scanner_enabled && rows.some((r) => r.scanner_enabled) ? (
            <div className="mx-5 mt-4 rounded-lg bg-amber-500/10 px-3.5 py-2 text-[12.5px] text-amber-700 dark:text-amber-400">
              The master switch above is off, so these investors don’t see the scanner yet.
            </div>
          ) : null}
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-[13px]">
              <thead>
                <tr className="bg-primary text-left text-[12px] font-bold uppercase tracking-[0.06em] text-white dark:bg-primary/85">
                  <th className="px-5 py-2.5">Investor</th>
                  {showAll && <th className="px-3 py-2.5">Sub-admin</th>}
                  <th className="px-3 py-2.5">Scanner access</th>
                  <th className="px-3 py-2.5">Own daily credits</th>
                  <th className="px-3 py-2.5">Gets per day</th>
                  <th className="px-5 py-2.5 text-right">Used today</th>
                </tr>
              </thead>
              <tbody>
                {loading && <tr><td colSpan={showAll ? 6 : 5} className="px-5 py-10 text-center text-muted">Loading…</td></tr>}
                {!loading && shown.length === 0 && <tr><td colSpan={showAll ? 6 : 5} className="px-5 py-10 text-center text-muted">{rows.length ? "No match." : "No investors yet — add them under Investors."}</td></tr>}
                {shown.map((r, i) => {
                  const edit = creditEdit[r.id];
                  const editing = edit !== undefined && edit !== (r.scanner_daily_credits === null ? "" : String(r.scanner_daily_credits));
                  return (
                    <tr key={r.id} className={`border-b border-border/60 ${i % 2 ? "bg-surface dark:bg-white/[0.03]" : "bg-card"}`}>
                      <td className="px-5 py-3">
                        <div className="font-semibold text-heading">{r.name}</div>
                        <div className="text-[12px] tabular-nums text-muted">{r.mobile}{!r.is_active ? " · login disabled" : ""}</div>
                      </td>
                      {showAll && (
                        <td className="px-3 py-3">
                          <div className="font-semibold text-heading">{r.created_by_name || "—"}</div>
                          <div className="text-[12px] tabular-nums text-muted">{r.created_by_mobile || ""}</div>
                        </td>
                      )}
                      <td className="px-3 py-3">
                        <div className="flex items-center gap-2.5">
                          <Switch label={`finEdge Scanner for ${r.name}`} checked={r.scanner_enabled} disabled={busyRow === r.id} onChange={(v) => updateRow(r.id, { scanner_enabled: v })} />
                          <span className={`text-[12px] font-semibold ${r.scanner_enabled && settings?.investor_scanner_enabled ? "text-emerald-600 dark:text-emerald-400" : "text-muted"}`}>
                            {r.scanner_enabled ? (settings?.investor_scanner_enabled ? "Visible" : "On (master off)") : "Hidden"}
                          </span>
                        </div>
                      </td>
                      <td className="px-3 py-3">
                        <div className="flex items-center gap-2">
                          <input
                            className={`${inputCls} h-9 w-[110px]`}
                            inputMode="numeric"
                            placeholder={`Global (${settings?.daily_credits ?? "-"})`}
                            value={edit ?? (r.scanner_daily_credits === null ? "" : String(r.scanner_daily_credits))}
                            onChange={(e) => setCreditEdit((c) => ({ ...c, [r.id]: e.target.value.replace(/\D/g, "") }))}
                            aria-label={`Daily credits for ${r.name}`}
                          />
                          {editing ? (
                            <button type="button" disabled={busyRow === r.id} onClick={() => saveCredits(r.id)}
                              className="inline-flex h-9 items-center rounded-lg bg-primary px-3 text-[12px] font-semibold text-white disabled:opacity-50">Save</button>
                          ) : null}
                        </div>
                      </td>
                      <td className="px-3 py-3 font-heading font-bold tabular-nums text-heading">{r.effective_daily_credits}</td>
                      <td className="px-5 py-3 text-right tabular-nums">
                        <span className={r.used_today >= r.effective_daily_credits ? "font-semibold text-red-500" : "text-body"}>{r.used_today}</span>
                        <span className="text-muted"> / {r.effective_daily_credits}</span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          </>
          )}
        </section>
      </div>
    </>
  );
}
