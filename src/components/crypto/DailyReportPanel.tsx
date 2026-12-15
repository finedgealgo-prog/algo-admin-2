// DailyReportPanel.tsx
// ────────────────────
// Crypto daily report for ONE Delta account (= one user): each day's PnL, charges, net and % of the
// account's capital, next to the "Crypto X" day report (PnL, capital, lot multiplier) typed in by the
// admin / sub-admin. Used by the "Daily Report" tab on PnL Analysis and by the Crypto → Daily Report page.
// Everyone can read; the edit controls show only when the API says can_edit (admin / the account's sub-admin).
import { memo, useCallback, useEffect, useMemo, useState } from "react";
import { LineChart, TableProperties } from "lucide-react";
import LoadingCard from "./LoadingCard";
import Chart from "react-apexcharts";
import type { ApexOptions } from "apexcharts";
import { useTheme } from "../../context/ThemeContext";
import { authFetch } from "../../utils/authGuard";

const API_BASE = ((import.meta.env.VITE_ALGO2_API_BASE_URL as string) || "http://localhost:8010").replace(/\/+$/, "");
const URL_BASE = `${API_BASE}/crypto/daily-report`;
const GREEN = "#42a53f";
const RED = "#fe595c";

type Row = {
  date: string; gross: number; charges: number; net: number; pct: number; cum_net: number; cum_pct: number; trades: number;
  cx_pnl: number | null; cx_capital: number | null; cx_lot_multiplier: number | null; cx_pct: number | null; cx_source: "" | "sheet" | "edited"; note: string;
};
type CryptoX = {
  name: string; capital: number; base_capital: number; lot_multiplier: number; note: string; first_date: string; last_date: string;
  total_pnl: number; total_pct: number; monthly: { month: string; pnl: number; roi_pct: number; btc_pct: number }[];
};
type Block = { net: number; pct: number; gross: number; charges: number };
type Report = {
  account: { id: string; name: string };
  usd_inr_rate: number;
  capital_source: "set" | "deposits";
  can_edit: boolean;
  can_edit_cx: boolean;
  summary: { capital: number; today: Block & { date: string }; overall: Block };
  crypto_x: CryptoX | null;
  rows: Row[];
};

const inr = (v: number, d = 2) => `${v < 0 ? "-" : ""}₹${Math.abs(v).toLocaleString("en-IN", { minimumFractionDigits: d, maximumFractionDigits: d })}`;
const pct = (v: number | null | undefined) => (v == null ? "–" : `${v > 0 ? "+" : ""}${v.toFixed(2)}%`);
const color = (v: number | null | undefined) => (!v ? undefined : v > 0 ? GREEN : RED);
const todayIso = () => new Date().toISOString().slice(0, 10);

type Form = { date: string; cx_pnl: string; cx_capital: string; cx_lot_multiplier: string; note: string };
const emptyForm = (): Form => ({ date: todayIso(), cx_pnl: "", cx_capital: "", cx_lot_multiplier: "", note: "" });
const num = (s: string): number | null => (s.trim() === "" || Number.isNaN(Number(s)) ? null : Number(s));

async function errorText(res: Response): Promise<string> {
  const b = (await res.json().catch(() => null)) as { detail?: string } | null;
  return b?.detail || `Request failed (${res.status})`;
}

export default function DailyReportPanel({ accountId, tz = "trade", refreshKey = 0, range = null }: { accountId: string; tz?: "trade" | "utc" | "ist"; refreshKey?: number; range?: [string, string] | null }) {
  const [data, setData] = useState<Report | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [form, setForm] = useState<Form>(emptyForm);
  const [capitalText, setCapitalText] = useState("");
  const [busy, setBusy] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [cxScope, setCxScope] = useState<"same" | "full">("same");
  const [journalOpened, setJournalOpened] = useState(false);
  const [tab, setTab] = useState<"equity" | "journal">("equity");

  const load = useCallback(async () => {
    if (!accountId) return;
    setLoading(true);
    setError("");
    try {
      const res = await authFetch(`${URL_BASE}?account_id=${encodeURIComponent(accountId)}&tz=${tz}`);
      if (!res.ok) throw new Error(await errorText(res));
      const body = (await res.json()) as Report;
      setData(body);
      setCapitalText(String(body.summary.capital || ""));
    } catch (e) {
      setData(null);
      setError(e instanceof Error ? e.message : "Failed to load the daily report");
    } finally {
      setLoading(false);
    }
  }, [accountId, tz]);
  // a different account / day basis starts from the loading card again, then the content fades up
  useEffect(() => { setData(null); }, [accountId, tz]);
  useEffect(() => { void load(); }, [load, refreshKey]);

  // the period picked on the PnL Analysis page (7D / 30D / FY / custom …) narrows everything shown here
  const vrows = useMemo(() => (data?.rows ?? []).filter((r) => !range || (r.date >= range[0] && r.date <= range[1])), [data, range?.[0], range?.[1]]); // eslint-disable-line react-hooks/exhaustive-deps
  const rows = useMemo(() => [...vrows].reverse(), [vrows]); // newest first
  const canEdit = !!data?.can_edit; // this account's capital
  const canEditCx = !!data?.can_edit_cx; // Crypto X data (shared, stored in the database)
  const [adding, setAdding] = useState(false);
  const addDay = () => { setAdding(true); setForm({ ...emptyForm(), cx_capital: data?.crypto_x?.capital ? String(data.crypto_x.capital) : "", cx_lot_multiplier: data?.crypto_x?.lot_multiplier ? String(data.crypto_x.lot_multiplier) : "" }); setEditOpen(true); };
  const editRow = (r: Row) => { setAdding(false); setEditOpen(true); setForm({ date: r.date, cx_pnl: r.cx_pnl == null ? "" : String(r.cx_pnl), cx_capital: r.cx_capital == null ? "" : String(r.cx_capital), cx_lot_multiplier: r.cx_lot_multiplier == null ? "" : String(r.cx_lot_multiplier), note: r.note }) };

  const send = async (url: string, init: RequestInit) => {
    setBusy(true);
    setError("");
    try {
      const res = await authFetch(url, { headers: { "Content-Type": "application/json" }, ...init });
      if (!res.ok) throw new Error(await errorText(res));
      await load();
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Save failed");
      return false;
    } finally {
      setBusy(false);
    }
  };
  const saveEntry = async () => {
    const ok = await send(`${URL_BASE}/entry`, {
      method: "PUT",
      body: JSON.stringify({
        date: form.date, cx_pnl: num(form.cx_pnl), cx_capital: num(form.cx_capital),
        cx_lot_multiplier: num(form.cx_lot_multiplier), note: form.note,
      }),
    });
    if (ok) { setForm(emptyForm()); setEditOpen(false); }
  };
  // memoised so a tab switch doesn't rebuild the data every chart is fed (and the charts aren't re-diffed)
  const acctDays = useMemo(() => vrows.filter((r) => r.trades > 0 || r.gross !== 0 || r.charges !== 0), [vrows]);
  const cxDays = useMemo(() => vrows.filter((r) => r.cx_pnl != null), [vrows]);
  const cxCap = data?.crypto_x?.capital ?? 0;
  const aFrom = acctDays[0]?.date, aTo = acctDays[acctDays.length - 1]?.date;
  // Crypto X equity curve + monthly cards: from the account's first day (default), or its full history
  const cxScoped = useMemo(() => (cxScope === "same" && aFrom ? cxDays.filter((r) => r.date >= aFrom && r.date <= (aTo as string)) : cxDays), [cxScope, cxDays, aFrom, aTo]);
  const capitalBase = data?.summary.capital ?? 0;
  const acctPerfItems = useMemo(() => acctDays.map((r) => ({ date: r.date, pnl: r.net, ret: r.pct })), [acctDays]);
  const cxPerfItems = useMemo(() => cxScoped.map((r) => ({ date: r.date, pnl: r.cx_pnl as number, ret: r.cx_pct ?? 0 })), [cxScoped]);
  const curveA = useMemo(() => ({ name: data?.account.name ?? "Account", base: capitalBase, items: acctDays.map((r) => ({ date: r.date, pnl: r.net })) }), [data?.account.name, capitalBase, acctDays]);
  const curveB = useMemo(() => ({ name: "Crypto X", base: cxCap, items: cxDays.map((r) => ({ date: r.date, pnl: r.cx_pnl as number })) }), [cxCap, cxDays]);
  const removeEntry = (date: string) => {
    if (window.confirm(`Delete the Crypto X record for ${date} from this account's report?`)) void send(`${URL_BASE}/entry?date=${date}`, { method: "DELETE" });
  };
  const saveCapital = () => void send(`${URL_BASE}/capital`, { method: "PUT", body: JSON.stringify({ account_id: accountId, capital_inr: num(capitalText) ?? 0 }) });

  if (loading && !data) return <LoadingCard title="Loading daily report…" hint="Fetching the account ledger and Crypto X results." />;
  const s = data?.summary;
  const input = "h-9 rounded-lg border border-border bg-card px-3 text-[13px] text-heading focus:border-primary focus:outline-none";

  const sumOf = (f: (r: Row) => number, list: Row[]) => list.reduce((t, r) => t + f(r), 0);
  // "last day" = the newest finished day in the picked period (no period → the last finished trading day)
  const aLast = range ? (() => { const r = acctDays[acctDays.length - 1]; return r ? { date: r.date, net: r.net, pct: r.pct } : { date: range[1], net: 0, pct: 0 }; })() : s?.today;
  const aTotal = range ? (() => { const net = sumOf((r) => r.net, acctDays); return { net, pct: s?.capital ? (net / s.capital) * 100 : 0 }; })() : s?.overall;
  const cxLastRow = range ? cxDays[cxDays.length - 1] : cxDays.find((r) => r.date === s?.today.date);
  const cxLastDate = range ? (cxLastRow?.date ?? range[1]) : (s?.today.date ?? "");
  // Crypto X equity curve + monthly cards: from the account's first day (default), or its full history
  const cxNet = sumOf((r) => r.cx_pnl as number, cxDays);
  const accountCharts = <Performance title={`${data?.account.name ?? "Account"} performance`} base={s?.capital ?? 0} items={acctPerfItems} />;
  const scopeToggle = <ScopeToggle value={cxScope} onChange={setCxScope} />;
  const cxCharts = <Performance title={`Crypto X performance${cxScope === "same" && aFrom ? ` · ${aFrom} → ${aTo}` : " · full history"}`} action={scopeToggle} base={cxCap} items={cxPerfItems} />;
  const accWins = acctDays.filter((r) => r.net > 0).length;
  const accLoss = acctDays.filter((r) => r.net < 0).length;
  const cxWins = cxDays.filter((r) => (r.cx_pnl as number) > 0).length;
  const cxLoss = cxDays.filter((r) => (r.cx_pnl as number) < 0).length;
  const accountCard = data && s && (
    <section className="mb-4">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <h3 className="nx-panel-title font-heading text-[15px] font-bold text-heading">{data.account.name} — account details</h3>
        <span className="text-[11.5px] text-muted">{acctDays.length ? `${acctDays[0].date} → ${acctDays[acctDays.length - 1].date} · ` : ""}PnL after charges · ₹{data.usd_inr_rate}/$</span>
      </div>
      <div className="nx-stagger grid grid-cols-1 gap-3 min-[460px]:grid-cols-2 lg:grid-cols-3">
        <Kpi icon="🏦" label="Capital" sub={data.capital_source === "set" ? "Set by admin" : "Net deposits"}
          value={inr(s.capital, 0)}
          valueNode={canEdit ? (
            <div className="mt-0.5 flex items-center gap-1.5">
              <input type="number" value={capitalText} onChange={(e) => setCapitalText(e.target.value)} className="h-8 w-24 rounded-lg border border-border bg-card px-2 text-[12.5px] text-heading focus:border-primary focus:outline-none" />
              <button type="button" disabled={busy} onClick={saveCapital} className="nx-btn nx-btn-primary h-8 px-3 text-[12px]">Save</button>
            </div>
          ) : undefined} />
        <Kpi icon="🏛️" label="Current equity" value={inr(s.capital + (aTotal?.net ?? 0))} sub={`Capital + overall net`} c={color(aTotal?.net)} />
        <Kpi icon="📆" label={`Last day · ${aLast?.date ?? ""}`} value={inr(aLast?.net ?? 0)} sub={pct(aLast?.pct ?? 0)} c={color(aLast?.net)} />
        <Kpi icon="💰" label="Overall net" value={inr(aTotal?.net ?? 0)} sub={pct(aTotal?.pct ?? 0)} c={color(aTotal?.net)} />
        <Kpi icon="📅" label="Avg daily P&L" value={inr(acctDays.length ? (aTotal?.net ?? 0) / acctDays.length : 0)} sub={`${acctDays.length} total days · per session`} c={color(aTotal?.net)} />
        <Kpi icon="🎯" label="Win rate" value={`${acctDays.length ? ((accWins / acctDays.length) * 100).toFixed(1) : "0.0"}%`} sub={`${accWins}W / ${accLoss}L`} c={GREEN} bar={acctDays.length ? (accWins / acctDays.length) * 100 : 0} />
        <Kpi icon="🏆" label="Winning days" value={String(accWins)} sub={acctDays.length ? `${((accWins / acctDays.length) * 100).toFixed(1)}% win rate` : ""} c={GREEN} />
        <Kpi icon="📉" label="Losing days" value={String(accLoss)} sub={acctDays.length ? `${((accLoss / acctDays.length) * 100).toFixed(1)}% of days` : ""} c={RED} />
        <Kpi icon="🧾" label="Total charges" value={inr(sumOf((r) => r.charges, acctDays))} sub="brokerage + GST" />
      </div>
    </section>
  );
  const cryptoXCard = data?.crypto_x && (
    <section className="mb-4">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <h3 className="nx-panel-title font-heading text-[15px] font-bold text-heading">{data.crypto_x.name} — live results</h3>
        <span className="flex flex-wrap items-center gap-3">
          <span className="text-[11.5px] text-muted">{data.crypto_x.first_date} → {data.crypto_x.last_date} · net of taxes &amp; charges</span>
          {canEditCx && <button type="button" onClick={addDay} className="nx-btn nx-btn-primary h-8 px-4 text-[12px]">+ Add day</button>}
        </span>
      </div>
      <div className="nx-stagger grid grid-cols-1 gap-3 min-[460px]:grid-cols-2 lg:grid-cols-3">
        <Kpi icon="🏦" label="Capital" value={inr(data.crypto_x.capital, 0)} sub={data.crypto_x.lot_multiplier ? `${data.crypto_x.lot_multiplier}× lots` : ""} />
        <Kpi icon="🏛️" label="Current equity" value={inr(cxCap + cxNet, 0)} sub="Capital + overall net" c={color(cxNet)} />
        <Kpi icon="📆" label={`Last day · ${cxLastDate}`} value={cxLastRow ? inr(cxLastRow.cx_pnl as number) : "–"} sub={cxLastRow ? pct(cxLastRow.cx_pct ?? (cxCap ? ((cxLastRow.cx_pnl as number) / cxCap) * 100 : 0)) : ""} c={color(cxLastRow?.cx_pnl)} />
        <Kpi icon="💰" label="Overall net" value={inr(cxNet, 0)} sub={pct(cxCap ? (cxNet / cxCap) * 100 : 0)} c={color(cxNet)} />
        <Kpi icon="📅" label="Avg daily P&L" value={inr(cxDays.length ? cxNet / cxDays.length : 0)} sub={`${cxDays.length} total days · per session`} c={color(cxNet)} />
        <Kpi icon="🎯" label="Win rate" value={`${cxDays.length ? ((cxWins / cxDays.length) * 100).toFixed(1) : "0.0"}%`} sub={`${cxWins}W / ${cxLoss}L`} c={GREEN} bar={cxDays.length ? (cxWins / cxDays.length) * 100 : 0} />
        <Kpi icon="🏆" label="Winning days" value={String(cxWins)} sub={cxDays.length ? `${((cxWins / cxDays.length) * 100).toFixed(1)}% win rate` : ""} c={GREEN} />
        <Kpi icon="📉" label="Losing days" value={String(cxLoss)} sub={cxDays.length ? `${((cxLoss / cxDays.length) * 100).toFixed(1)}% of days` : ""} c={RED} />
        <Kpi icon="🔢" label="Lot multiplier" value={data.crypto_x.lot_multiplier ? `${data.crypto_x.lot_multiplier}×` : "–"} sub={`1X base ${inr(data.crypto_x.base_capital, 0)}`} />
      </div>
    </section>
  );
  const extremes = (items: { date: string; pnl: number; pct: number; a: [string, string]; b: [string, string] }[]) => {
    if (!items.length) return null;
    const best = items.reduce((m, x) => (x.pnl > m.pnl ? x : m));
    const worst = items.reduce((m, x) => (x.pnl < m.pnl ? x : m));
    return (
      <div className="mb-4 grid grid-cols-1 gap-3 md:grid-cols-2">
        {best.pnl > 0 && <ExtremeCard kind="win" item={best} />}
        {worst.pnl < 0 && <ExtremeCard kind="loss" item={worst} />}
      </div>
    );
  };
  const accountExtremes = extremes(acctDays.map((r) => ({ date: r.date, pnl: r.net, pct: r.pct, a: ["PnL", inr(r.gross)], b: ["Charges", inr(r.charges)] })));
  const cxExtremes = extremes(cxDays.map((r) => ({ date: r.date, pnl: r.cx_pnl as number, pct: r.cx_pct ?? 0, a: ["Capital", r.cx_capital == null ? "–" : inr(r.cx_capital, 0)], b: ["Lot ×", r.cx_lot_multiplier == null ? "–" : `${r.cx_lot_multiplier}×`] })));

  return (
    <div className="font-body text-body">
      {error && <div className="mb-4 rounded-2xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-red-600">{error}</div>}
      {s && (
        <div className="nx-stagger">
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            <div className="min-w-0">{accountCard}{accountExtremes}</div>
            <div className="min-w-0">{cryptoXCard}{cxExtremes}</div>
          </div>

          <div role="tablist" aria-label="Performance" className="mb-4 flex flex-wrap items-center gap-1 border-b border-border">
            {([["equity", "Equity curve", LineChart], ["journal", "Daily journal", TableProperties]] as const).map(([k, label, Icon]) => (
              <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => { if (k === "journal") setJournalOpened(true); setTab(k); }}
                className={`-mb-px inline-flex h-11 items-center gap-2 border-b-[3px] px-4 text-sm font-semibold transition ${tab === k ? "border-primary text-primary" : "border-transparent text-muted hover:text-heading"}`}>
                <Icon className="size-4" aria-hidden="true" /> {label}
              </button>
            ))}
          </div>

          {/* both tabs stay mounted once opened — switching is just show / hide, no chart rebuild */}
          <div hidden={tab !== "equity"}>
            <CompareChart a={curveA} b={curveB} mode={cxScope} onMode={setCxScope} />
            <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
              <div className="min-w-0">{accountCharts}</div>
              <div className="min-w-0">{cxCharts}</div>
            </div>
          </div>
          {journalOpened && <div hidden={tab !== "journal"}><ReportTable rows={rows} capital={s.capital} canEdit={canEditCx} onEdit={editRow} onClear={removeEntry} /></div>}
        </div>
      )}
      {editOpen && (
        <div className="fixed inset-0 z-[100000] flex items-center justify-center bg-black/40 p-4" onClick={() => setEditOpen(false)}>
          <div className="w-full max-w-md rounded-2xl border border-border bg-card p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <div className="mb-3 font-heading text-[15px] font-bold text-heading">{adding ? "Add Crypto X day" : `Edit Crypto X · ${form.date}`}</div>
            <div className="grid grid-cols-2 gap-3">
              {adding && <Field label="Date"><input type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} className={`${input} w-full`} /></Field>}
              <Field label="Crypto X PnL (₹)"><input type="number" value={form.cx_pnl} onChange={(e) => setForm({ ...form, cx_pnl: e.target.value })} className={`${input} w-full`} autoFocus /></Field>
              <Field label="Capital (₹)"><input type="number" value={form.cx_capital} onChange={(e) => setForm({ ...form, cx_capital: e.target.value })} className={`${input} w-full`} /></Field>
              <Field label="Lot multiplier"><input type="number" step="any" value={form.cx_lot_multiplier} onChange={(e) => setForm({ ...form, cx_lot_multiplier: e.target.value })} className={`${input} w-full`} /></Field>
              <Field label="Note"><input value={form.note} maxLength={300} onChange={(e) => setForm({ ...form, note: e.target.value })} className={`${input} w-full`} /></Field>
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" className="nx-btn nx-btn-outline h-9 px-4 text-[12.5px]" onClick={() => setEditOpen(false)}>Cancel</button>
              <button type="button" disabled={busy || !form.date || num(form.cx_pnl) == null} className="nx-btn nx-btn-primary h-9 px-5 text-[12.5px]" onClick={() => void saveEntry()}>{busy ? "Saving…" : adding ? "Add" : "Update"}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function ExtremeCard({ kind, item }: { kind: "win" | "loss"; item: { date: string; pnl: number; pct: number; a: [string, string]; b: [string, string] } }) {
  const win = kind === "win";
  const c = win ? GREEN : RED;
  return (
    <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-theme-xs" style={{ borderLeft: `4px solid ${c}` }}>
      <div className="flex flex-wrap items-start justify-between gap-2 p-3 pb-2">
        <div className="flex items-center gap-3">
          <span className="flex h-9 w-9 items-center justify-center rounded-lg" style={{ background: soft(item.pnl), color: c }}>
            {win ? (
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4Z" /><path d="M17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3" /></svg>
            ) : (
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m22 17-8.5-8.5-5 5L2 7" /><path d="M16 17h6v-6" /></svg>
            )}
          </span>
          <div>
            <div className="text-[10.5px] font-semibold uppercase tracking-wider text-muted">{win ? "Maximum profit day" : "Maximum loss day"}</div>
            <div className="font-heading text-[15px] font-extrabold text-heading">{prettyDate(item.date)} <span className="text-[11px] font-semibold uppercase text-muted">{new Date(`${item.date}T00:00:00Z`).toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" })}</span></div>
          </div>
        </div>
        <span className="rounded-full px-2.5 py-0.5 text-[12px] font-bold" style={{ background: soft(item.pnl), color: c }}>{pct(item.pct)}</span>
      </div>
      <div className="mx-3 mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-xl bg-surface-alt px-3 py-2.5">
        <div>
          <div className="text-[10.5px] font-semibold uppercase text-muted">{win ? "Profit" : "Loss"}</div>
          <div className="font-heading text-[1.1rem] font-extrabold tabular-nums" style={{ color: c }}>{inr(item.pnl)}</div>
        </div>
        <div className="text-right">
          <div className="text-[10.5px] font-semibold uppercase text-muted">{item.a[0]}</div>
          <div className="text-[13px] font-bold tabular-nums text-heading">{item.a[1]}</div>
        </div>
        <div className="text-right">
          <div className="text-[10.5px] font-semibold uppercase text-muted">{item.b[0]}</div>
          <div className="text-[13px] font-bold tabular-nums text-heading">{item.b[1]}</div>
        </div>
      </div>
    </div>
  );
}

// the PnL Analysis page's card: rounded panel, title with the short teal bar, hairline under the header
function Panel({ title, actions, children, className = "" }: { title: React.ReactNode; actions?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <div className={`rounded-2xl border border-border bg-card shadow-theme-xs ${className}`}>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3 sm:px-5 sm:py-3.5">
        <h6 className="nx-panel-title min-w-0 font-heading text-[15px] font-bold text-heading">{title}</h6>
        {actions}
      </div>
      <div className="p-3 sm:p-4">{children}</div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="flex flex-col gap-1"><span className="text-[11.5px] font-medium text-heading">{label}</span>{children}</label>;
}


// ── the day-by-day table: filter, page size, sticky header, % pills with magnitude bars, totals ──
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const dayName = (iso: string) => WEEKDAYS[new Date(`${iso}T00:00:00Z`).getUTCDay()];
const soft = (v: number | null | undefined) => (!v ? "transparent" : v > 0 ? "rgba(66,165,63,0.12)" : "rgba(254,89,92,0.12)");

function PctPill({ v, max }: { v: number | null | undefined; max: number }) {
  if (v == null) return <span className="text-muted">–</span>;
  const w = max ? Math.min(100, (Math.abs(v) / max) * 100) : 0;
  return (
    <span className="relative inline-block min-w-[74px] overflow-hidden rounded-md px-2 py-0.5 text-center text-[12px] font-bold" style={{ background: soft(v), color: color(v) }}>
      <span className="absolute bottom-0 left-0 h-[2px] rounded" style={{ width: `${w}%`, background: color(v) }} />
      {pct(v)}
    </span>
  );
}

// opaque header / footer fills (the sticky header must hide the rows scrolling under it)
const TINT = "bg-card bg-[linear-gradient(rgba(14,154,176,0.12),rgba(14,154,176,0.12))]";

function ReportTable({ rows, capital, canEdit, onEdit, onClear }: { rows: Row[]; capital: number; canEdit: boolean; onEdit: (r: Row) => void; onClear: (date: string) => void }) {
  const [filter, setFilter] = useState<"all" | "profit" | "loss" | "cx">("all");
  const [q, setQ] = useState("");
  const [cycle, setCycle] = useState("all");
  const [asc, setAsc] = useState(false);
  const [size, setSize] = useState(20);
  const [page, setPage] = useState(0);
  const months = useMemo(() => [...new Set(rows.map((r) => r.date.slice(0, 7)))].sort().reverse(), [rows]);
  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const f = rows.filter((r) =>
      (cycle === "all" || r.date.slice(0, 7) === cycle)
      && (filter === "all" ? true : filter === "profit" ? r.net > 0 : filter === "loss" ? r.net < 0 : r.cx_pnl != null)
      && (!needle || r.date.includes(needle) || prettyDate(r.date).toLowerCase().includes(needle)));
    return asc ? [...f].sort((x, y) => x.date.localeCompare(y.date)) : [...f].sort((x, y) => y.date.localeCompare(x.date));
  }, [rows, filter, q, cycle, asc]);
  const pages = size === 0 ? 1 : Math.max(1, Math.ceil(shown.length / size));
  const cur = Math.min(page, pages - 1);
  const view = size === 0 ? shown : shown.slice(cur * size, cur * size + size);
  const maxPct = Math.max(0, ...shown.map((r) => Math.abs(r.pct)));
  const maxCx = Math.max(0, ...shown.map((r) => Math.abs(r.cx_pct ?? 0)));
  const sum = (f: (r: Row) => number) => shown.reduce((t, r) => t + f(r), 0);
  const hasAcct = (r: Row) => r.trades > 0 || r.gross !== 0 || r.charges !== 0;
  const cxCapital = [...rows].reverse().find((r) => r.cx_capital)?.cx_capital ?? 0;
  // overall (running) PnL and % per day, counted from the first day shown; % is on that account's / Crypto X's capital
  const cum = useMemo(() => {
    const m = new Map<string, { aNet: number; aPct: number; xNet: number; xPct: number }>();
    let a = 0, x = 0, xCap = 0;
    [...rows].sort((p, q2) => p.date.localeCompare(q2.date)).forEach((r) => {
      a += r.net;
      if (r.cx_pnl != null) { x += r.cx_pnl; xCap = r.cx_capital || xCap; }
      m.set(r.date, { aNet: a, aPct: capital ? (a / capital) * 100 : 0, xNet: x, xPct: xCap ? (x / xCap) * 100 : 0 });
    });
    return m;
  }, [rows, capital]);
  const ctl = "h-9 rounded-lg border border-border bg-card px-3 text-[12.5px] text-heading focus:border-primary focus:outline-none";
  return (
    <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-theme-xs">
      <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-3">
        <span className="nx-panel-title mr-2 font-heading text-[15px] font-bold text-heading">Day-wise report</span>
        <input value={q} onChange={(e) => { setQ(e.target.value); setPage(0); }} placeholder="Search date or month…" className={`${ctl} min-w-[200px] flex-1`} />
        <label className="flex items-center gap-2 text-[12px] text-muted">Cycle
          <select value={cycle} onChange={(e) => { setCycle(e.target.value); setPage(0); }} className={ctl}>
            <option value="all">All ({rows.length} days)</option>
            {months.map((m) => <option key={m} value={m}>{monthLabel(m)} ({rows.filter((r) => r.date.slice(0, 7) === m).length} days)</option>)}
          </select>
        </label>
        <label className="flex items-center gap-2 text-[12px] text-muted">View
          <select value={filter} onChange={(e) => { setFilter(e.target.value as typeof filter); setPage(0); }} className={ctl}>
            <option value="all">All</option><option value="profit">Profit days</option><option value="loss">Loss days</option><option value="cx">Crypto X records</option>
          </select>
        </label>
        <button type="button" onClick={() => setAsc((v) => !v)} className={`${ctl} font-semibold`}>Date {asc ? "↑" : "↓"}</button>
        <label className="flex items-center gap-2 text-[12px] text-muted">Rows
          <select value={size} onChange={(e) => { setSize(Number(e.target.value)); setPage(0); }} className={ctl}>
            {[10, 20, 50, 100].map((n) => <option key={n} value={n}>{n}</option>)}<option value={0}>All</option>
          </select>
        </label>
        <span className="ml-auto text-[12px] font-semibold text-primary">{shown.length} of {rows.length} daily records</span>
      </div>
      <div className="max-h-[70vh] overflow-auto">
        <table className="w-full min-w-[1000px] table-fixed border-separate border-spacing-0 text-[12.5px]">
          {/* 5 + 5 data columns share the width equally, so the Account and Crypto X blocks are the same size */}
          <colgroup>
            <col /><col /><col /><col /><col />
            <col style={{ width: 28 }} />
            <col /><col /><col /><col /><col />
          </colgroup>
          <thead className="sticky top-0 z-10">
            <tr className="text-[10.5px] font-bold uppercase tracking-wider text-body">
              <th colSpan={5} className={`${TINT} rounded-tl-xl px-3 py-1.5 text-left text-primary`}>Account · PnL with charges <span className="ml-3 normal-case tracking-normal text-muted">Total: <b className="tabular-nums" style={{ color: color(sum((r) => r.net)) }}>{inr(sum((r) => r.net))}</b></span></th>
              <th rowSpan={2} className="bg-card" />
              <th colSpan={5} className={`${TINT} rounded-tr-xl px-3 py-1.5 text-left text-primary`}>Crypto X <span className="ml-3 normal-case tracking-normal text-muted">Total: <b className="tabular-nums" style={{ color: color(sum((r) => r.cx_pnl ?? 0)) }}>{inr(sum((r) => r.cx_pnl ?? 0))}</b></span></th>
            </tr>
            <tr className="text-right text-[11px] font-bold uppercase tracking-wide text-muted">
              <th className={`${TINT} px-3 py-2 text-left`}>Date</th><th className={`${TINT} px-3 py-2`}>PnL</th><th className={`${TINT} px-3 py-2`}>%</th><th className={`${TINT} px-3 py-2`}>Overall PnL</th><th className={`${TINT} px-3 py-2`}>Overall %</th>
              <th className={`${TINT} px-3 py-2 text-left`}>Date</th><th className={`${TINT} px-3 py-2`}>PnL</th><th className={`${TINT} px-3 py-2`}>%</th><th className={`${TINT} px-3 py-2`}>Overall PnL</th><th className={`${TINT} px-3 py-2`}>Overall %</th>
            </tr>
          </thead>
          <tbody>
            {view.length === 0 && <tr><td colSpan={11} className="px-3 py-10 text-center text-muted">Nothing to show for this filter</td></tr>}
            {view.map((r, i) => {
              const c = cum.get(r.date);
              const has = r.trades > 0 || r.gross !== 0 || r.charges !== 0;
              const stripe = i % 2 ? "bg-surface-alt/40" : "";
              return (
                <tr key={r.date} className="text-right tabular-nums transition-colors hover:[&>td:not(.gap)]:bg-primary/5">
                  <td className={`whitespace-nowrap border-t border-border px-3 py-2 text-left ${stripe}`}>
                    {!has ? <span className="text-muted">–</span> : <><span className="font-semibold text-heading">{prettyDate(r.date)}</span> <span className="ml-0.5 text-[10.5px] font-semibold uppercase text-muted">{dayName(r.date)}</span></>}
                  </td>
                  <td className={`border-t border-border px-3 py-2 font-bold ${stripe}`} style={{ color: color(r.net) }}>{has ? inr(r.net) : "–"}</td>
                  <td className={`border-t border-border px-3 py-2 ${stripe}`}>{has ? <PctPill v={r.pct} max={maxPct} /> : <span className="text-muted">–</span>}</td>
                  <td className={`border-t border-border px-3 py-2 ${stripe}`} style={{ color: color(c?.aNet) }}>{has ? inr(c?.aNet ?? 0) : "–"}</td>
                  <td className={`border-t border-border px-3 py-2 font-semibold ${stripe}`} style={{ color: color(c?.aNet) }}>{has ? pct(c?.aPct) : "–"}</td>
                  <td className="gap" />
                  <td className={`whitespace-nowrap border-t border-border px-3 py-2 text-left ${stripe}`}>
                    {r.cx_pnl == null ? <span className="text-muted">–</span> : (
                      <span className="inline-flex items-center gap-1">
                        <span className="font-semibold text-heading">{prettyDate(r.date)}</span> <span className="ml-0.5 text-[10.5px] font-semibold uppercase text-muted">{dayName(r.date)}</span>
                        {canEdit && (
                          <>
                            <button type="button" title="Edit" aria-label="Edit" className="ml-1.5 rounded p-1 text-muted hover:bg-primary/10 hover:text-primary" onClick={() => onEdit(r)}>
                              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" /></svg>
                            </button>
                            <button type="button" title="Delete" aria-label="Delete" className="rounded p-1 text-muted hover:bg-red-500/10 hover:text-red-500" onClick={() => onClear(r.date)}>
                              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 6h18" /><path d="M8 6V4h8v2" /><path d="M19 6l-1 14H6L5 6" /><path d="M10 11v6M14 11v6" /></svg>
                            </button>
                          </>
                        )}
                      </span>
                    )}
                  </td>
                  <td className={`border-t border-border px-3 py-2 font-bold ${stripe}`} style={{ color: color(r.cx_pnl) }}>{r.cx_pnl == null ? "–" : inr(r.cx_pnl)}</td>
                  <td className={`border-t border-border px-3 py-2 ${stripe}`}>{r.cx_pnl == null ? <span className="text-muted">–</span> : <PctPill v={r.cx_pct} max={maxCx} />}</td>
                  <td className={`border-t border-border px-3 py-2 ${stripe}`} style={{ color: color(c?.xNet) }}>{r.cx_pnl == null ? "–" : inr(c?.xNet ?? 0)}</td>
                  <td className={`border-t border-border px-3 py-2 font-semibold ${stripe}`} style={{ color: color(c?.xNet) }}>{r.cx_pnl == null ? "–" : pct(c?.xPct)}</td>
                </tr>
              );
            })}
          </tbody>
          {shown.length > 0 && (
            <tfoot className="sticky bottom-0 z-10 text-right text-[12px] font-bold tabular-nums">
              <tr>
                <td className={`${TINT} px-3 py-2.5 text-left text-heading`}>Total · {shown.filter(hasAcct).length} days <span className="font-medium text-muted">({shown.filter((r) => r.net > 0).length}W / {shown.filter((r) => r.net < 0).length}L)</span></td>
                <td className={`${TINT} px-3 py-2.5`} style={{ color: color(sum((r) => r.net)) }}>{inr(sum((r) => r.net))}</td>
                <td className={`${TINT} px-3 py-2.5`}><span style={{ color: color(sum((r) => r.net)) }}>{pct(capital ? (sum((r) => r.net) / capital) * 100 : 0)}</span></td>
                <td className={TINT} /><td className={TINT} />
                <td className="gap" />
                <td className={`${TINT} px-3 py-2.5 text-left text-heading`}>Total · {shown.filter((r) => r.cx_pnl != null).length} days <span className="font-medium text-muted">({shown.filter((r) => (r.cx_pnl ?? 0) > 0).length}W / {shown.filter((r) => (r.cx_pnl ?? 0) < 0).length}L)</span></td>
                <td className={`${TINT} px-3 py-2.5`} style={{ color: color(sum((r) => r.cx_pnl ?? 0)) }}>{inr(sum((r) => r.cx_pnl ?? 0))}</td>
                <td className={`${TINT} px-3 py-2.5`}><span style={{ color: color(sum((r) => r.cx_pnl ?? 0)) }}>{pct(cxCapital ? (sum((r) => r.cx_pnl ?? 0) / cxCapital) * 100 : 0)}</span></td>
                <td className={TINT} /><td className={TINT} />
              </tr>
            </tfoot>
          )}
        </table>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-4 py-2.5 text-[12px] text-muted">
        <span>{shown.length === 0 ? "0 rows" : size === 0 ? `All ${shown.length} rows` : `${cur * size + 1}–${Math.min(shown.length, cur * size + size)} of ${shown.length}`} · newest first</span>
        {size !== 0 && pages > 1 && (
          <div className="flex items-center gap-1">
            <button type="button" disabled={cur === 0} onClick={() => setPage(cur - 1)} className="rounded-md border border-border px-2.5 py-1 font-semibold disabled:opacity-40">‹ Prev</button>
            <span className="px-2">Page {cur + 1} / {pages}</span>
            <button type="button" disabled={cur >= pages - 1} onClick={() => setPage(cur + 1)} className="rounded-md border border-border px-2.5 py-1 font-semibold disabled:opacity-40">Next ›</button>
          </div>
        )}
      </div>
    </div>
  );
}

// ── "Journal" view: summary tiles, search / month cycle / view filters, month banner, status-pill table ──
const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const monthLabel = (k: string) => `${MONTH_NAMES[Number(k.slice(5, 7)) - 1]} ${k.slice(0, 4)}`;
const prettyDate = (d: string) => `${Number(d.slice(8, 10))} ${MONTH_NAMES[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}`;


// ── equity curve / daily return / monthly net chart + month-wise cards ─────────────────────────
const shortInr = (v: number) => {
  const a = Math.abs(v), sg = v < 0 ? "-" : "";
  return a >= 1e5 ? `${sg}₹${(a / 1e5).toFixed(a >= 1e6 ? 0 : 1)}L` : a >= 1e3 ? `${sg}₹${(a / 1e3).toFixed(a >= 1e4 ? 0 : 1)}k` : `${sg}₹${a.toFixed(0)}`;
};

const Performance = memo(PerformanceBase, (p, n) => p.title === n.title && p.base === n.base && p.items === n.items);
function PerformanceBase({ title, base, items, action }: { title: string; base: number; action?: React.ReactNode; items: { date: string; pnl: number; ret: number }[] }) {
  const { theme } = useTheme();
  const dark = theme === "dark";
  const mode = "equity" as "equity" | "daily" | "monthly";
  const days = useMemo(() => [...items].sort((a, b) => a.date.localeCompare(b.date)), [items]);
  const equity = useMemo(() => { let v = base; return days.map((d) => [new Date(`${d.date}T00:00:00Z`).getTime(), +(v += d.pnl).toFixed(2)]); }, [days, base]);
  const months = useMemo(() => {
    const m = new Map<string, number>();
    days.forEach((d) => m.set(d.date.slice(0, 7), (m.get(d.date.slice(0, 7)) ?? 0) + d.pnl));
    return [...m.entries()].map(([k, v]) => ({ key: k, pnl: v, pct: base ? (v / base) * 100 : 0 }));
  }, [days, base]);
  if (!days.length) return null;
  const end = equity[equity.length - 1][1] as number;
  const text = dark ? "#9fb4b8" : "#3d4857";
  const common: ApexOptions = {
    chart: { toolbar: { show: false }, zoom: { enabled: false }, fontFamily: "Inter, sans-serif", animations: { enabled: false }, foreColor: text, background: "transparent" },
    dataLabels: { enabled: false },
    grid: { borderColor: "rgba(127,140,150,0.18)", strokeDashArray: 4 },
    tooltip: { theme: dark ? "dark" : "light" },
    legend: { show: false },
  };
  const monthName = (k: string) => `${MONTH_NAMES[Number(k.slice(5, 7)) - 1]} ${k.slice(0, 4)}`;
  const options: ApexOptions = mode === "equity"
    ? { ...common, chart: { ...common.chart, type: "area" }, colors: [GREEN], stroke: { width: 2, curve: "straight" },
        fill: { type: "gradient", gradient: { shadeIntensity: 1, opacityFrom: 0.35, opacityTo: 0.02, stops: [0, 100] } },
        xaxis: { type: "datetime", labels: { datetimeUTC: true } },
        yaxis: { labels: { formatter: (v: number) => shortInr(v) } },
        annotations: { yaxis: base ? [{ y: base, borderColor: "#8892a0", strokeDashArray: 4, label: { text: `Base: ${shortInr(base)}`, position: "right", style: { color: "#fff", background: "#8892a0", fontSize: "10px" } } }] : [] },
        tooltip: { ...common.tooltip, x: { format: "dd MMM yyyy" }, y: { formatter: (v: number) => inr(v) } } }
    : mode === "daily"
      ? { ...common, chart: { ...common.chart, type: "bar" }, colors: [GREEN], plotOptions: { bar: { columnWidth: "80%", colors: { ranges: [{ from: -1e9, to: -0.0001, color: RED }] } } },
          xaxis: { type: "datetime", labels: { datetimeUTC: true } }, yaxis: { labels: { formatter: (v: number) => `${v.toFixed(0)}%` } },
          tooltip: { ...common.tooltip, x: { format: "dd MMM yyyy" }, y: { formatter: (v: number) => pct(v) } } }
      : { ...common, chart: { ...common.chart, type: "bar" }, colors: [GREEN], plotOptions: { bar: { columnWidth: "55%", colors: { ranges: [{ from: -1e12, to: -0.0001, color: RED }] } } },
          xaxis: { categories: months.map((m) => monthName(m.key)) }, yaxis: { labels: { formatter: (v: number) => shortInr(v) } },
          tooltip: { ...common.tooltip, y: { formatter: (v: number) => inr(v) } } };
  const series = mode === "equity" ? [{ name: "Equity", data: equity }]
    : mode === "daily" ? [{ name: "Daily return", data: days.map((d) => [new Date(`${d.date}T00:00:00Z`).getTime(), +d.ret.toFixed(2)]) }]
    : [{ name: "Monthly net", data: months.map((m) => +m.pnl.toFixed(2)) }];

  return (
    <>
      <Panel className="mb-4" title={title} actions={action}>
        <div className="mb-2 text-[11.5px] text-muted">{mode === "equity" ? `Equity compounding from base ${inr(base, 0)} to current ${inr(end)}` : mode === "daily" ? "Daily return % on capital" : "Net PnL per month"}</div>
        <Chart key={mode} type={mode === "equity" ? "area" : "bar"} height={260} options={options} series={series as ApexAxisChartSeries} />
      </Panel>
      <Panel className="mb-4" title={<>Monthly returns summary <span className="text-[11.5px] font-medium text-muted">({months.length} {months.length === 1 ? "cycle" : "cycles"})</span></>}>
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 xl:grid-cols-3 2xl:grid-cols-4">
          {months.map((m) => (
            <div key={m.key} className="rounded-xl border p-3" style={{ borderColor: m.pnl >= 0 ? "rgba(66,165,63,0.45)" : "rgba(254,89,92,0.45)", background: soft(m.pnl) }}>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11.5px] font-bold text-heading">{monthName(m.key)}</span>
                <span className="rounded px-1.5 py-0.5 text-[10px] font-bold" style={{ color: color(m.pnl), background: soft(m.pnl), border: `1px solid ${m.pnl >= 0 ? GREEN : RED}` }}>{pct(m.pct)}</span>
              </div>
              <div className="mt-1.5 font-heading text-[15px] font-extrabold tabular-nums" style={{ color: color(m.pnl) }}>{inr(m.pnl)}</div>
            </div>
          ))}
        </div>
      </Panel>
    </>
  );
}

// ── one full-width chart with both equity curves: cumulative return % on each one's own capital, so they compare fairly ──
type Curve = { name: string; base: number; items: { date: string; pnl: number }[] };
const CompareChart = memo(CompareChartBase);
function CompareChartBase({ a, b, mode, onMode }: { a: Curve; b: Curve; mode: "same" | "full"; onMode: (m: "same" | "full") => void }) {
  const { theme } = useTheme();
  const dark = theme === "dark";
  const line = (c: Curve) => {
    let v = 0;
    return [...c.items].sort((x, y) => x.date.localeCompare(y.date)).map((d) => [new Date(`${d.date}T00:00:00Z`).getTime(), c.base ? +(((v += d.pnl) / c.base) * 100).toFixed(2) : 0]);
  };
  // default "same period": Crypto X is cut to the dates this account actually has data for;
  // "Full curve": every day of both, Crypto X from its own first day
  const dates = a.items.map((d) => d.date).sort();
  const from = dates[0], to = dates[dates.length - 1];
  const bUse = mode === "same" && from ? { ...b, items: b.items.filter((d) => d.date >= from && d.date <= to) } : b;
  const sa = line(a), sb = line(bUse);
  if (!sa.length && !sb.length) return null;
  const last = (x: number[][]) => (x.length ? x[x.length - 1][1] : 0);
  const options: ApexOptions = {
    chart: { type: "line", toolbar: { show: false }, zoom: { enabled: false }, fontFamily: "Inter, sans-serif", animations: { enabled: false }, foreColor: dark ? "#9fb4b8" : "#3d4857", background: "transparent" },
    colors: ["#0e9ab0", "#f59e0b"],
    stroke: { width: 2.2, curve: "straight" },
    dataLabels: { enabled: false },
    grid: { borderColor: "rgba(127,140,150,0.18)", strokeDashArray: 4 },
    legend: { position: "top", horizontalAlign: "right" },
    xaxis: { type: "datetime", labels: { datetimeUTC: true } },
    yaxis: { labels: { formatter: (v: number) => `${v.toFixed(0)}%` } },
    annotations: { yaxis: [{ y: 0, borderColor: "#8892a0", strokeDashArray: 4 }] },
    tooltip: { theme: dark ? "dark" : "light", shared: true, intersect: false, x: { format: "dd MMM yyyy" }, y: { formatter: (v: number) => pct(v) } },
  };
  return (
    <Panel className="mb-4" title={`Equity curves — ${a.name} vs ${b.name}`} actions={<ScopeToggle value={mode} onChange={onMode} />}>
      <div className="mb-1 text-[11.5px] text-muted">{mode === "same" && from ? `Same period ${from} → ${to} · ` : "Full history · "}cumulative return % on each one's own capital ({inr(a.base, 0)} vs {inr(b.base, 0)})</div>
      <div className="mb-1 flex w-full flex-wrap gap-x-4 text-[12px] font-semibold tabular-nums">
        <span style={{ color: "#0e9ab0" }}>{a.name}: {pct(last(sa))}</span>
        <span style={{ color: "#f59e0b" }}>{b.name}: {pct(last(sb))}</span>
      </div>
      <Chart key={mode} type="line" height={320} options={options} series={[{ name: a.name, data: sa }, { name: b.name, data: sb }] as ApexAxisChartSeries} />
    </Panel>
  );
}

function ScopeToggle({ value, onChange }: { value: "same" | "full"; onChange: (v: "same" | "full") => void }) {
  return (
    <div className="inline-flex overflow-hidden rounded-lg border border-border text-[11.5px]">
      {([["same", "Same period"], ["full", "Full curve"]] as const).map(([k, label]) => (
        <button key={k} type="button" onClick={() => onChange(k)} className={`px-3 py-1.5 font-semibold ${value === k ? "bg-primary text-white" : "bg-card text-body hover:text-primary"}`}>{label}</button>
      ))}
    </div>
  );
}

// KPI card (same as the PnL Analysis page's): icon box, label, big number, sub text, optional bottom bar
function Kpi({ icon, label, value, sub, c, bar, valueNode }: { icon: string; label: string; value?: string; sub?: React.ReactNode; c?: string; bar?: number; valueNode?: React.ReactNode }) {
  return (
    <div className="nx-stat-card relative flex min-w-0 items-center gap-3 overflow-hidden rounded-2xl border border-border bg-card px-3 py-3.5 shadow-theme-xs sm:px-4">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-[18px] sm:h-11 sm:w-11 sm:text-[20px]" style={{ background: (c ?? "#0e9bb0") + "1a" }}>{icon}</span>
      <div className="min-w-0">
        <div className="truncate text-[11px] font-semibold uppercase tracking-[0.06em] text-muted">{label}</div>
        {valueNode ?? <div className="break-words font-heading text-[1rem] font-bold leading-tight tabular-nums sm:text-[1.1rem]" style={{ color: c }}>{value}</div>}
        {sub !== undefined && sub !== "" && <div className="text-[11.5px] font-semibold tabular-nums text-muted">{sub}</div>}
      </div>
      {bar !== undefined && (
        <span className="absolute inset-x-0 bottom-0 h-[3px] bg-border"><span className="block h-full rounded-r-full" style={{ width: `${Math.min(Math.max(bar, 0), 100)}%`, background: c ?? "#0e9bb0" }} /></span>
      )}
    </div>
  );
}

