// CryptoAlgotestAccounts.tsx
// ──────────────────────────
// Crypto → AlgoTest Accounts. Add as many AlgoTest logins as needed; the Strategy page then
// lets you pick one of them for each bulk backtest (one backtest at a time per account).
import { useCallback, useEffect, useState } from "react";
import PageMeta from "../../components/common/PageMeta";
import { authFetch } from "../../utils/authGuard";

const ALGO2 = ((import.meta.env.VITE_ALGO2_API_BASE_URL as string) || "http://localhost:8010").replace(/\/+$/, "");
const URL_ = `${ALGO2}/crypto/strategy-scan/accounts`;

type Account = {
  id: string;
  label: string;
  phone: string;
  has_credentials: boolean;
  logged_in: boolean;
  expires_in_seconds: number | null;
  last_error: string;
  busy_job_id: string;
  busy_job_name: string;
};

async function api<T>(url: string, method = "GET", body?: unknown): Promise<T> {
  const r = await authFetch(url, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(typeof data?.detail === "string" ? data.detail : `HTTP ${r.status}`);
  return data as T;
}

const cardCls = "rounded-xl border border-border bg-card p-5";
const inputCls = "w-full rounded-md border border-border bg-card px-3 py-2 text-sm text-heading focus:outline-none";
const primaryBtn = "rounded-md bg-primary px-5 py-2.5 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50";
const ghostBtn = "rounded-md border border-border px-3 py-1.5 text-[12px] font-semibold text-body disabled:opacity-50";
const th = "border-b border-border bg-surface-alt px-3 py-2.5 text-left text-[11px] font-bold uppercase text-body";
const td = "border-b border-border px-3 py-3 text-body";

function expiry(seconds: number | null) {
  if (seconds === null) return "";
  if (seconds <= 0) return "expired";
  return seconds >= 3600 ? `${Math.floor(seconds / 3600)}h left` : `${Math.floor(seconds / 60)}m left`;
}

export default function CryptoAlgotestAccounts() {
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [error, setError] = useState("");
  const [working, setWorking] = useState("");
  // null = form closed, "new" = adding, else the id being edited
  const [editing, setEditing] = useState<string | null>(null);
  const [label, setLabel] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");

  const load = useCallback(async () => {
    try {
      setAccounts((await api<{ accounts: Account[] }>(URL_)).accounts);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);
  useEffect(() => {
    void load();
    const timer = window.setInterval(() => void load(), 5000);
    return () => window.clearInterval(timer);
  }, [load]);

  const run = async (key: string, fn: () => Promise<unknown>) => {
    setWorking(key);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setWorking("");
      await load();
    }
  };

  const open = (a?: Account) => {
    setEditing(a ? a.id : "new");
    setLabel(a?.label ?? "");
    setPhone("");
    setPassword("");
  };

  const save = () =>
    run("save", async () => {
      const added = editing === "new";
      const saved = await api<Account>(added ? URL_ : `${URL_}/${editing}`, added ? "POST" : "PUT", { label, phone, password });
      setEditing(null);
      // log in straight away: a wrong number or password shows up now, not in the middle of a scan
      await api<Account>(`${URL_}/${saved.id}/login`, "POST", {}).catch((e) => setError((e as Error).message));
    });

  const remove = (a: Account) => {
    if (!window.confirm(`Remove ${a.label}? Its saved login is deleted; past backtests and results stay.`)) return;
    void run(a.id, () => api(`${URL_}/${a.id}`, "DELETE"));
  };

  return (
    <>
      <PageMeta title="AlgoTest Accounts" description="AlgoTest logins used for bulk backtests" />
      <div className="space-y-5 font-body text-body">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="font-heading text-2xl font-extrabold tracking-tight text-heading">AlgoTest Accounts</h1>
            <p className="mt-1 text-[13px] text-muted">
              Add as many AlgoTest logins as you need. On Crypto → Strategy you pick one of them for every bulk backtest; each account runs one backtest at a time,
              and different accounts run side by side.
            </p>
          </div>
          <button type="button" className={primaryBtn} onClick={() => open()}>Add account</button>
        </div>

        {error && <p className="text-sm font-medium text-red-500">{error}</p>}

        {editing && (
          <div className={cardCls}>
            <h2 className="text-lg font-semibold text-heading">{editing === "new" ? "Add AlgoTest account" : "Edit account"}</h2>
            <div className="mt-3 grid gap-4 sm:grid-cols-3">
              <label className="text-[12px] text-muted">Name (your label)
                <input className={inputCls} value={label} onChange={(e) => setLabel(e.target.value)} placeholder="e.g. Account 3" autoComplete="off" />
              </label>
              <label className="text-[12px] text-muted">AlgoTest phone number
                <input className={inputCls} value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="10-digit number" autoComplete="off" />
              </label>
              <label className="text-[12px] text-muted">Password{editing !== "new" && " (empty = keep the saved one)"}
                <input type="password" className={inputCls} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
              </label>
            </div>
            <div className="mt-4 flex gap-3">
              <button type="button" className={primaryBtn} disabled={!phone || (editing === "new" && !password) || working === "save"} onClick={() => void save()}>
                {working === "save" ? "Saving…" : "Save & login"}
              </button>
              <button type="button" className={ghostBtn} onClick={() => setEditing(null)}>Cancel</button>
            </div>
          </div>
        )}

        <div className={`${cardCls} overflow-x-auto`}>
          <table className="w-full border-separate border-spacing-0 text-[13px]">
            <thead>
              <tr>{["Account", "Phone", "Login", "Status", ""].map((h) => <th key={h} className={th}>{h}</th>)}</tr>
            </thead>
            <tbody>
              {accounts.map((a) => (
                <tr key={a.id}>
                  <td className={`${td} font-semibold text-heading`}>{a.label}</td>
                  <td className={td}>{a.phone || "—"}</td>
                  <td className={td}>
                    <span className={`rounded px-1.5 py-0.5 text-[11px] font-bold ${a.logged_in ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400" : "bg-red-500/15 text-red-500"}`}>
                      {a.logged_in ? "Logged in" : "Not logged in"}
                    </span>
                    {a.logged_in && <span className="ml-2 text-[12px] text-muted">{expiry(a.expires_in_seconds)}</span>}
                    {a.last_error && !a.logged_in && <div className="mt-1 text-[12px] text-red-500">{a.last_error}</div>}
                  </td>
                  <td className={td}>
                    {a.busy_job_id ? <span className="font-semibold text-amber-500">In progress{a.busy_job_name ? ` · ${a.busy_job_name}` : ""}</span> : <span className="text-muted">Free</span>}
                  </td>
                  <td className={`${td} whitespace-nowrap text-right`}>
                    <div className="flex justify-end gap-2">
                      {!a.logged_in && a.has_credentials && (
                        <button type="button" className={ghostBtn} disabled={Boolean(a.busy_job_id) || working === a.id} onClick={() => void run(a.id, () => api(`${URL_}/${a.id}/login`, "POST", {}))}>
                          {working === a.id ? "Logging in…" : "Login"}
                        </button>
                      )}
                      {a.id === "primary" ? (
                        !a.has_credentials && <span className="text-[12px] text-muted">Log in on the AlgoTest Positions page</span>
                      ) : (
                        <>
                          <button type="button" className={ghostBtn} disabled={Boolean(a.busy_job_id)} onClick={() => open(a)}>Edit</button>
                          <button type="button" className={`${ghostBtn} !text-red-500`} disabled={Boolean(a.busy_job_id) || working === a.id} onClick={() => remove(a)}>Remove</button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
              {!accounts.length && <tr><td colSpan={5} className={`${td} text-center text-muted`}>Loading…</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
