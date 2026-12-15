// CryptoDailyReport.tsx
// ─────────────────────
// Crypto → Daily Report. Admin / sub-admin: every account's today + overall loss % in one table, pick an
// account to add its Crypto X daily report (PnL, capital, lot multiplier). Users / investors: view only.
import { useEffect, useState } from "react";
import PageMeta from "../../components/common/PageMeta";
import DailyReportPanel from "../../components/crypto/DailyReportPanel";
import { useAuth } from "../../context/AuthContext";
import { authFetch } from "../../utils/authGuard";

const API_BASE = ((import.meta.env.VITE_ALGO2_API_BASE_URL as string) || "http://localhost:8010").replace(/\/+$/, "");
const GREEN = "#42a53f";
const RED = "#fe595c";

type Block = { net: number; pct: number };
type Overview = { id: string; name: string; capital: number; today: Block; overall: Block };

const inr = (v: number) => `${v < 0 ? "-" : ""}₹${Math.abs(v).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
const pct = (v: number) => `${v > 0 ? "+" : ""}${v.toFixed(2)}%`;
const col = (v: number) => (v > 0 ? GREEN : v < 0 ? RED : undefined);

export default function CryptoDailyReport() {
  const { user } = useAuth();
  const isEditor = !!user?.is_admin || user?.role === "subadmin";
  const [accounts, setAccounts] = useState<{ id: string; name: string }[]>([]);
  const [overview, setOverview] = useState<Overview[]>([]);
  const [accountId, setAccountId] = useState("");
  const [tz, setTz] = useState<"trade" | "utc" | "ist">("trade");
  const [error, setError] = useState("");
  const [tick, setTick] = useState(0);

  useEffect(() => {
    void (async () => {
      try {
        const res = await authFetch(isEditor ? `${API_BASE}/crypto/daily-report/overview?tz=${tz}` : `${API_BASE}/crypto/pnl-accounts`);
        const body = await res.json().catch(() => null);
        if (!res.ok || !body?.accounts) throw new Error(body?.detail || `Request failed (${res.status})`);
        setAccounts(body.accounts);
        if (isEditor) setOverview(body.accounts);
        setAccountId((cur) => (body.accounts.some((a: { id: string }) => a.id === cur) ? cur : body.accounts[0]?.id || ""));
        setError("");
      } catch (e) {
        setError(e instanceof Error ? e.message : "Failed to load accounts");
      }
    })();
  }, [isEditor, tz, tick]);

  return (
    <>
      <PageMeta title="Crypto Daily Report | Algo Admin" description="Daily PnL, loss % and Crypto X report per account" />
      <div className="font-body text-body">
        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card px-5 py-3">
          <h1 className="font-heading text-[1.15rem] font-extrabold text-heading">Daily Report</h1>
          <select value={accountId} onChange={(e) => setAccountId(e.target.value)} className="ml-3 rounded-xl border border-border bg-card px-3 py-1.5 text-[0.9rem] font-semibold text-heading focus:border-primary focus:outline-none">
            {accounts.length === 0 && <option value="">No account</option>}
            {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
          <div className="ml-auto inline-flex overflow-hidden rounded-full border border-border text-[0.8rem]">
            {(["trade", "utc", "ist"] as const).map((z) => (
              <button key={z} type="button" onClick={() => setTz(z)} className={`px-3 py-1 font-semibold ${tz === z ? "bg-primary text-white" : "bg-card text-body"}`}title={z === "trade" ? "Trading day: 5:30 PM IST → next day 5:29 PM IST" : undefined}>{z === "trade" ? "Trade day (5:30 PM IST)" : `${z.toUpperCase()} day`}</button>
            ))}
          </div>
          {!isEditor && <span className="text-[12px] text-muted">View only</span>}
        </div>
        {error && <div className="mb-4 rounded-2xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-red-600">{error}</div>}

        {isEditor && overview.length > 0 && (
          <div className="mb-4 overflow-x-auto rounded-2xl border border-border bg-card shadow-theme-xs">
            <table className="w-full min-w-[640px] text-[12.5px]">
              <thead>
                <tr className="bg-surface-alt text-right text-[11px] font-bold uppercase tracking-wide text-body">
                  <th className="px-3 py-2 text-left">User account</th><th className="px-3 py-2">Capital</th>
                  <th className="px-3 py-2">Last day</th><th className="px-3 py-2">Last day %</th><th className="px-3 py-2">Overall</th><th className="px-3 py-2">Overall %</th>
                </tr>
              </thead>
              <tbody>
                {overview.map((a) => (
                  <tr key={a.id} onClick={() => setAccountId(a.id)} className={`cursor-pointer border-t border-border text-right tabular-nums hover:bg-surface-alt ${a.id === accountId ? "bg-surface-alt" : ""}`}>
                    <td className="px-3 py-2 text-left font-medium text-heading">{a.name}</td>
                    <td className="px-3 py-2">{inr(a.capital)}</td>
                    <td className="px-3 py-2" style={{ color: col(a.today.net) }}>{inr(a.today.net)}</td>
                    <td className="px-3 py-2 font-semibold" style={{ color: col(a.today.net) }}>{pct(a.today.pct)}</td>
                    <td className="px-3 py-2" style={{ color: col(a.overall.net) }}>{inr(a.overall.net)}</td>
                    <td className="px-3 py-2 font-semibold" style={{ color: col(a.overall.net) }}>{pct(a.overall.pct)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {accountId && <DailyReportPanel accountId={accountId} tz={tz} refreshKey={tick} />}
        {isEditor && accountId && <button type="button" className="mt-3 text-[12px] text-primary" onClick={() => setTick((t) => t + 1)}>Refresh overview</button>}
      </div>
    </>
  );
}
