import { useCallback, useEffect, useState } from "react";
import { Link, Navigate } from "react-router";
import PageMeta from "../../components/common/PageMeta";
import { Modal } from "../../components/ui/modal";
import { useAuth } from "../../context/AuthContext";
import { authFetch } from "../../utils/authGuard";

// Sub-admin page: investor logins (mobile + password) the sub-admin created, each tied to one
// Delta PnL account. Backend: algo-2_0 api/routers/investors.py — it only ever returns / edits
// investors created by the logged-in sub-admin, and scopes the investor's /crypto/pnl-* calls.
const ALGO2 = ((import.meta.env.VITE_ALGO2_API_BASE_URL as string) || "http://localhost:8010").replace(/\/+$/, "");
const API = `${ALGO2}/algo/investors`;

interface Investor { id: string; name: string; mobile: string; pnl_account_id: string; pnl_account_name: string; algotest_broker_id: string; is_active: boolean; created_at?: string }
interface Account { id: string; name: string }
interface Form { id?: string; name: string; mobile: string; password: string; pnl_account_id: string; algotest_broker_id: string; is_active: boolean }
const EMPTY: Form = { name: "", mobile: "", password: "", pnl_account_id: "", algotest_broker_id: "", is_active: true };

async function readError(res: Response) {
  try { const b = await res.json(); return typeof b?.detail === "string" ? b.detail : `HTTP ${res.status}`; } catch { return `HTTP ${res.status}`; }
}

const inputCls = "mt-1.5 block h-11 w-full rounded-xl border border-border bg-surface-alt/50 px-3.5 text-sm text-heading transition focus:border-primary focus:bg-card focus:outline-none focus:ring-4 focus:ring-primary/15";

export default function Investors() {
  const { user } = useAuth();
  const [investors, setInvestors] = useState<Investor[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  // AlgoTest broker accounts on the sub-admin's AlgoTest login (what the investor's Positions shows)
  const [brokers, setBrokers] = useState<Account[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [form, setForm] = useState<Form | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const [confirmDelete, setConfirmDelete] = useState<Investor | null>(null);
  const [query, setQuery] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [inv, acc] = await Promise.all([authFetch(API), authFetch(`${API}/pnl-accounts`)]);
      if (!inv.ok) throw new Error(await readError(inv));
      if (!acc.ok) throw new Error(await readError(acc));
      setInvestors((await inv.json()).investors ?? []);
      setAccounts((await acc.json()).accounts ?? []);
      // best effort: needs the sub-admin's AlgoTest session; the form says so if it's empty
      authFetch(`${API}/algotest-brokers`).then(async (r) => { if (r.ok) setBrokers((await r.json()).brokers ?? []); }).catch(() => {});
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  if (user && user.role !== "subadmin" && !user.is_admin) return <Navigate to="/dashboard" replace />;

  const save = async () => {
    if (!form) return;
    setSaving(true);
    setFormError("");
    try {
      const editing = !!form.id;
      const body = editing
        ? { name: form.name, pnl_account_id: form.pnl_account_id, algotest_broker_id: form.algotest_broker_id, is_active: form.is_active, ...(form.password ? { password: form.password } : {}) }
        : { name: form.name, mobile: form.mobile, password: form.password, pnl_account_id: form.pnl_account_id, algotest_broker_id: form.algotest_broker_id };
      const res = await authFetch(editing ? `${API}/${form.id}` : API, {
        method: editing ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) throw new Error(await readError(res));
      setForm(null);
      load();
    } catch (e) {
      setFormError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!confirmDelete) return;
    const res = await authFetch(`${API}/${confirmDelete.id}`, { method: "DELETE" });
    if (!res.ok) setError(await readError(res));
    setConfirmDelete(null);
    load();
  };

  const brokerName = (id: string) => brokers.find((b) => b.id === id)?.name ?? (id ? "Linked account" : "");
  const shown = investors.filter((i) => !query || `${i.name} ${i.mobile} ${i.pnl_account_name} ${brokerName(i.algotest_broker_id)}`.toLowerCase().includes(query.toLowerCase()));
  const valid = !!form && form.name.trim() && form.pnl_account_id && (form.id ? !form.password || form.password.length >= 6 : /^\d{10}$/.test(form.mobile) && form.password.length >= 6);

  return (
    <>
      <PageMeta title="Investors | FinEdgeAlgo" description="Investor logins and their PnL accounts" />
      <div className="mx-auto w-full max-w-6xl font-body">
        <div className="nx-fade-up mb-5 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="font-heading text-2xl font-extrabold tracking-tight text-heading">Investors</h1>
            <p className="text-[13px] text-muted">Logins you create here see only PnL Analysis (their PnL account) and Positions (their AlgoTest account, read-only). Add new Delta API keys on <Link to="/investors/accounts" className="font-semibold text-primary hover:underline">API Accounts</Link>.</p>
          </div>
          <button type="button" onClick={() => { setFormError(""); setForm({ ...EMPTY, pnl_account_id: accounts[0]?.id ?? "", algotest_broker_id: brokers[0]?.id ?? "" }); }}
            className="nx-btn nx-btn-primary h-10 px-5 text-[13px]">+ Add investor</button>
        </div>

        <div className="nx-fade-up overflow-hidden rounded-xl border border-border bg-card shadow-[0_1px_2px_rgba(16,24,40,0.05)]">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-3">
            <span className="font-heading text-[15px] font-bold text-heading">Your investors <span className="ml-1 rounded-full bg-surface-alt px-2 py-0.5 text-[11px] text-body">{investors.length}</span></span>
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search name, mobile, account"
              className="h-9 w-64 rounded-full border border-border bg-surface-alt/50 px-4 text-[13px] text-heading focus:border-primary focus:outline-none" />
          </div>
          {error && <div className="m-4 rounded-xl bg-red-500/10 px-4 py-2.5 text-[13px] text-red-500">{error}</div>}
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-[13px]">
              <thead>
                <tr className="bg-surface-alt text-left text-[11px] font-bold uppercase tracking-wide text-body">
                  <th className="px-5 py-2.5">Name</th>
                  <th className="px-3 py-2.5">Mobile (login)</th>
                  <th className="px-3 py-2.5">PnL account</th>
                  <th className="px-3 py-2.5">AlgoTest account</th>
                  <th className="px-3 py-2.5">Status</th>
                  <th className="px-3 py-2.5">Created</th>
                  <th className="px-5 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {loading && <tr><td colSpan={7} className="px-5 py-10 text-center text-muted">Loading…</td></tr>}
                {!loading && shown.length === 0 && <tr><td colSpan={7} className="px-5 py-10 text-center text-muted">{investors.length ? "No match." : "No investors yet — add one to give them a login."}</td></tr>}
                {shown.map((i) => (
                  <tr key={i.id} className="transition-colors hover:bg-surface-alt/50">
                    <td className="px-5 py-3">
                      <span className="flex items-center gap-2.5">
                        <span className="flex h-8 w-8 items-center justify-center rounded-full bg-primary/10 font-heading text-[13px] font-bold uppercase text-primary">{i.name.charAt(0)}</span>
                        <span className="font-semibold text-heading">{i.name}</span>
                      </span>
                    </td>
                    <td className="px-3 py-3 tabular-nums text-body">{i.mobile}</td>
                    <td className="px-3 py-3"><span className="rounded-full bg-primary/10 px-2.5 py-1 text-[12px] font-semibold text-primary">{i.pnl_account_name || "—"}</span></td>
                    <td className="px-3 py-3">{i.algotest_broker_id
                      ? <span className="rounded-full bg-amber-500/10 px-2.5 py-1 text-[12px] font-semibold text-amber-600">{brokerName(i.algotest_broker_id)}</span>
                      : <span className="text-[12px] text-muted">Not linked</span>}</td>
                    <td className="px-3 py-3">
                      <span className={`rounded-full px-2.5 py-1 text-[11px] font-bold uppercase ${i.is_active ? "bg-emerald-500/10 text-emerald-600" : "bg-surface-alt text-muted"}`}>{i.is_active ? "Active" : "Disabled"}</span>
                    </td>
                    <td className="px-3 py-3 text-muted">{i.created_at ? new Date(i.created_at).toLocaleDateString() : "—"}</td>
                    <td className="px-5 py-3">
                      <span className="flex justify-end gap-2">
                        <button type="button" className="nx-btn nx-btn-outline h-8 px-4 text-xs"
                          onClick={() => { setFormError(""); setForm({ id: i.id, name: i.name, mobile: i.mobile, password: "", pnl_account_id: i.pnl_account_id, algotest_broker_id: i.algotest_broker_id, is_active: i.is_active }); }}>Edit</button>
                        <button type="button" className="nx-btn nx-btn-danger h-8 px-4 text-xs" onClick={() => setConfirmDelete(i)}>Delete</button>
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* add / edit */}
      <Modal isOpen={!!form} onClose={() => !saving && setForm(null)} className="m-4 max-w-[480px]"
        closeButtonClassName="-right-3! -top-3! sm:-right-3.5! sm:-top-3.5! flex h-10 w-10 items-center justify-center rounded-full border border-border bg-card text-heading shadow-[0_10px_24px_-8px_rgba(1,19,22,0.45)] transition-all duration-300 hover:rotate-90 hover:border-primary hover:bg-primary hover:text-white">
        {form && (
          <div>
            <div className="relative overflow-hidden rounded-t-3xl border-b border-border px-6 pb-4 pt-5">
              <span aria-hidden className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-primary via-[#4cc3d6] to-accent" />
              <div className="text-[10.5px] font-bold uppercase tracking-[0.14em] text-primary">Investor login</div>
              <h2 className="font-heading text-[17px] font-bold text-heading">{form.id ? `Edit ${form.name}` : "Add investor"}</h2>
            </div>
            <div className="grid gap-4 px-6 py-5">
              <label className="text-[12px] font-semibold text-heading">Name
                <input className={inputCls} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Investor name" />
              </label>
              <label className="text-[12px] font-semibold text-heading">Mobile number <span className="font-normal text-muted">(their login ID)</span>
                <input className={`${inputCls} disabled:opacity-60`} value={form.mobile} disabled={!!form.id} inputMode="numeric" maxLength={10}
                  onChange={(e) => setForm({ ...form, mobile: e.target.value.replace(/\D/g, "").slice(0, 10) })} placeholder="10-digit mobile" />
              </label>
              <label className="text-[12px] font-semibold text-heading">{form.id ? "New password" : "Password"} {form.id && <span className="font-normal text-muted">(leave empty to keep the current one)</span>}
                <input className={inputCls} type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} placeholder="At least 6 characters" />
              </label>
              <label className="text-[12px] font-semibold text-heading">PnL account
                <select className={inputCls} value={form.pnl_account_id} onChange={(e) => setForm({ ...form, pnl_account_id: e.target.value })}>
                  {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                </select>
              </label>
              <label className="text-[12px] font-semibold text-heading">AlgoTest account <span className="font-normal text-muted">(what their Positions menu shows)</span>
                <select className={inputCls} value={form.algotest_broker_id} onChange={(e) => setForm({ ...form, algotest_broker_id: e.target.value })}>
                  <option value="">Not linked — Positions stays empty</option>
                  {brokers.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                  {form.algotest_broker_id && !brokers.some((b) => b.id === form.algotest_broker_id) && <option value={form.algotest_broker_id}>Linked account</option>}
                </select>
                {brokers.length === 0 && <span className="mt-1 block text-[11.5px] font-normal text-amber-600">Your AlgoTest accounts couldn't be loaded — log in on AlgoTest Positions first.</span>}
              </label>
              {form.id && (
                <label className="flex cursor-pointer items-center justify-between rounded-xl border border-border px-3.5 py-2.5 text-[13px] font-semibold text-heading">
                  Login enabled
                  <input type="checkbox" className="h-4 w-4 accent-primary" checked={form.is_active} onChange={(e) => setForm({ ...form, is_active: e.target.checked })} />
                </label>
              )}
              {formError && <p className="rounded-xl bg-red-500/10 px-3 py-2 text-[13px] text-red-500">{formError}</p>}
            </div>
            <div className="flex justify-end gap-2 rounded-b-3xl border-t border-border bg-surface-alt/40 px-6 py-4">
              <button type="button" className="nx-btn nx-btn-outline h-10 px-5 text-[13px]" onClick={() => setForm(null)} disabled={saving}>Cancel</button>
              <button type="button" className="nx-btn nx-btn-primary h-10 px-6 text-[13px]" onClick={save} disabled={saving || !valid}>{saving ? "Saving…" : form.id ? "Save" : "Create login"}</button>
            </div>
          </div>
        )}
      </Modal>

      {/* delete confirm */}
      <Modal isOpen={!!confirmDelete} onClose={() => setConfirmDelete(null)} className="m-4 max-w-[420px]">
        {confirmDelete && (
          <div className="p-6">
            <h2 className="font-heading text-[17px] font-bold text-heading">Delete {confirmDelete.name}?</h2>
            <p className="mt-2 text-[13px] text-body">Their login ({confirmDelete.mobile}) stops working immediately. The PnL account itself isn't touched.</p>
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" className="nx-btn nx-btn-outline h-10 px-5 text-[13px]" onClick={() => setConfirmDelete(null)}>Cancel</button>
              <button type="button" className="nx-btn nx-btn-danger-solid h-10 px-6 text-[13px]" onClick={remove}>Delete</button>
            </div>
          </div>
        )}
      </Modal>
    </>
  );
}
