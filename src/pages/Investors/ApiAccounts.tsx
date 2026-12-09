import { useCallback, useEffect, useState } from "react";
import { Navigate } from "react-router";
import PageMeta from "../../components/common/PageMeta";
import { Modal } from "../../components/ui/modal";
import { useAuth } from "../../context/AuthContext";
import { authFetch } from "../../utils/authGuard";

// Sub-admin page: the Delta API accounts (crypto_pnl_accounts) that PnL Analysis reads and that
// investors are assigned to. Backend: algo-2_0 api/routers/investors.py /accounts — lists carry
// only the masked key; Edit fetches that one account's key + secret (/credentials) to fill the form.
const ALGO2 = ((import.meta.env.VITE_ALGO2_API_BASE_URL as string) || "http://localhost:8010").replace(/\/+$/, "");
const API = `${ALGO2}/algo/investors/accounts`;

interface Account { id: string; name: string; api_key_masked: string; has_secret: boolean; enabled: boolean; investors: number; created_at?: string }
interface Form { id?: string; name: string; api_key: string; api_secret: string; enabled: boolean }
// what the Edit form was filled with — only changed values are sent back
type Original = { api_key: string; api_secret: string };
type TestResult = { ok: boolean; message: string } | "running";

async function readError(res: Response) {
  try { const b = await res.json(); return typeof b?.detail === "string" ? b.detail : `HTTP ${res.status}`; } catch { return `HTTP ${res.status}`; }
}
const inputCls = "mt-1.5 block h-11 w-full rounded-xl border border-border bg-surface-alt/50 px-3.5 text-sm text-heading transition focus:border-primary focus:bg-card focus:outline-none focus:ring-4 focus:ring-primary/15";

export default function ApiAccounts() {
  const { user } = useAuth();
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [form, setForm] = useState<Form | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const [confirmDelete, setConfirmDelete] = useState<Account | null>(null);
  const [tests, setTests] = useState<Record<string, TestResult>>({});
  const [original, setOriginal] = useState<Original | null>(null);
  const [credLoading, setCredLoading] = useState(false);
  const [showSecret, setShowSecret] = useState(false);

  const openEdit = async (a: Account) => {
    setFormError("");
    setShowSecret(false);
    setOriginal(null);
    setForm({ id: a.id, name: a.name, api_key: "", api_secret: "", enabled: a.enabled });
    setCredLoading(true);
    try {
      const res = await authFetch(`${API}/${a.id}/credentials`);
      if (!res.ok) throw new Error(await readError(res));
      const c = await res.json();
      const filled = { api_key: c.api_key ?? "", api_secret: c.api_secret ?? "" };
      setOriginal(filled);
      setForm((f) => (f && f.id === a.id ? { ...f, ...filled } : f));
    } catch (e) {
      setFormError(`Couldn't load the current key: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setCredLoading(false);
    }
  };

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await authFetch(API);
      if (!res.ok) throw new Error(await readError(res));
      setAccounts((await res.json()).accounts ?? []);
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  if (user && user.role !== "subadmin" && !user.is_admin) return <Navigate to="/dashboard" replace />;

  const test = async (id: string) => {
    setTests((t) => ({ ...t, [id]: "running" }));
    try {
      const res = await authFetch(`${API}/${id}/test`, { method: "POST" });
      const body = res.ok ? await res.json() : { ok: false, message: await readError(res) };
      setTests((t) => ({ ...t, [id]: body }));
    } catch (e) {
      setTests((t) => ({ ...t, [id]: { ok: false, message: String(e) } }));
    }
  };

  const save = async () => {
    if (!form) return;
    setSaving(true);
    setFormError("");
    try {
      const editing = !!form.id;
      const keyChanged = !!form.api_key && form.api_key !== original?.api_key;
      const secretChanged = !!form.api_secret && form.api_secret !== original?.api_secret;
      const body = editing
        ? { name: form.name, enabled: form.enabled, ...(keyChanged ? { api_key: form.api_key } : {}), ...(secretChanged ? { api_secret: form.api_secret } : {}) }
        : { name: form.name, api_key: form.api_key, api_secret: form.api_secret };
      const res = await authFetch(editing ? `${API}/${form.id}` : API, {
        method: editing ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) throw new Error(await readError(res));
      const saved: Account = (await res.json()).account;
      setForm(null);
      await load();
      if (!editing || keyChanged || secretChanged) test(saved.id); // check new / changed keys straight away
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

  const valid = !!form && !credLoading && form.name.trim() && form.api_key.trim() && form.api_secret.trim();

  return (
    <>
      <PageMeta title="API Accounts | FinEdgeAlgo" description="Delta API accounts for PnL Analysis and investors" />
      <div className="mx-auto w-full max-w-6xl font-body">
        <div className="nx-fade-up mb-5 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="font-heading text-2xl font-extrabold tracking-tight text-heading">API Accounts</h1>
            <p className="text-[13px] text-muted">Delta Exchange API keys used by PnL Analysis. Add one here, then assign it to an investor on the Investors page.</p>
          </div>
          <button type="button" onClick={() => { setFormError(""); setShowSecret(false); setOriginal(null); setForm({ name: "", api_key: "", api_secret: "", enabled: true }); }}
            className="nx-btn nx-btn-primary h-10 px-5 text-[13px]">+ Add API account</button>
        </div>

        {error && <div className="mb-4 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-[13px] text-red-500">{error}</div>}

        <div className="nx-fade-up overflow-hidden rounded-xl border border-border bg-card shadow-[0_1px_2px_rgba(16,24,40,0.05)]">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] text-[13px]">
              <thead>
                <tr className="bg-surface-alt text-left text-[11px] font-bold uppercase tracking-wide text-body">
                  <th className="px-5 py-2.5">Account</th>
                  <th className="px-3 py-2.5">API key</th>
                  <th className="px-3 py-2.5">Status</th>
                  <th className="px-3 py-2.5">Investors</th>
                  <th className="px-3 py-2.5">Connection</th>
                  <th className="px-5 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {loading && <tr><td colSpan={6} className="px-5 py-10 text-center text-muted">Loading…</td></tr>}
                {!loading && accounts.length === 0 && <tr><td colSpan={6} className="px-5 py-10 text-center text-muted">No API accounts yet.</td></tr>}
                {accounts.map((a) => {
                  const t = tests[a.id];
                  return (
                    <tr key={a.id} className="transition-colors hover:bg-surface-alt/50">
                      <td className="px-5 py-3">
                        <span className="flex items-center gap-2.5">
                          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4"><circle cx="8" cy="15" r="4" /><path d="M10.8 12.2L20 3M17 6l3 3M15 8l2 2" /></svg>
                          </span>
                          <span className="font-semibold text-heading">{a.name}</span>
                        </span>
                      </td>
                      <td className="px-3 py-3 font-mono text-[12px] text-body">{a.api_key_masked}{!a.has_secret && <span className="ml-2 font-body text-[11px] text-amber-600">no secret</span>}</td>
                      <td className="px-3 py-3">
                        <span className={`rounded-full px-2.5 py-1 text-[11px] font-bold uppercase ${a.enabled ? "bg-emerald-500/10 text-emerald-600" : "bg-surface-alt text-muted"}`}>{a.enabled ? "Enabled" : "Disabled"}</span>
                      </td>
                      <td className="px-3 py-3 text-body">{a.investors}</td>
                      <td className="max-w-[300px] px-3 py-3 text-[12px]">
                        {t === "running" ? <span className="text-muted">Testing…</span>
                          : t ? <span className={t.ok ? "text-emerald-600" : "text-red-500"}>{t.ok ? "✓ " : "✕ "}{t.message}</span>
                          : <span className="text-muted">Not tested</span>}
                      </td>
                      <td className="px-5 py-3">
                        <span className="flex justify-end gap-2">
                          <button type="button" className="nx-btn nx-btn-soft h-8 px-4 text-xs" disabled={t === "running"} onClick={() => test(a.id)}>Test</button>
                          <button type="button" className="nx-btn nx-btn-outline h-8 px-4 text-xs"
                            onClick={() => openEdit(a)}>Edit</button>
                          <button type="button" className="nx-btn nx-btn-danger h-8 px-4 text-xs" disabled={a.investors > 0}
                            title={a.investors > 0 ? "Investors still use this account" : ""} onClick={() => setConfirmDelete(a)}>Delete</button>
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
        <p className="mt-3 text-[12px] text-muted">Delta only accepts calls from whitelisted IPs — if Test says the IP isn't whitelisted, add that IP to the key on Delta Exchange (API keys → edit → IP whitelist).</p>
      </div>

      <Modal isOpen={!!form} onClose={() => !saving && setForm(null)} className="m-4 max-w-[480px]"
        closeButtonClassName="-right-3! -top-3! sm:-right-3.5! sm:-top-3.5! flex h-10 w-10 items-center justify-center rounded-full border border-border bg-card text-heading shadow-[0_10px_24px_-8px_rgba(1,19,22,0.45)] transition-all duration-300 hover:rotate-90 hover:border-primary hover:bg-primary hover:text-white">
        {form && (
          <div>
            <div className="relative overflow-hidden rounded-t-3xl border-b border-border px-6 pb-4 pt-5">
              <span aria-hidden className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-primary via-[#4cc3d6] to-accent" />
              <div className="text-[10.5px] font-bold uppercase tracking-[0.14em] text-primary">Delta Exchange API</div>
              <h2 className="font-heading text-[17px] font-bold text-heading">{form.id ? `Edit ${form.name}` : "Add API account"}</h2>
            </div>
            <div className="grid gap-4 px-6 py-5">
              <label className="text-[12px] font-semibold text-heading">Account name
                <input className={inputCls} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. Saravanan M" />
              </label>
              <label className="text-[12px] font-semibold text-heading">API key
                <input className={`${inputCls} font-mono`} value={form.api_key} autoComplete="off" spellCheck={false} disabled={credLoading}
                  onChange={(e) => setForm({ ...form, api_key: e.target.value })} placeholder={credLoading ? "Loading…" : "Delta API key"} />
              </label>
              <label className="text-[12px] font-semibold text-heading">API secret
                <span className="relative mt-1.5 block">
                  <input className={`${inputCls} mt-0! pr-11 font-mono`} type={showSecret ? "text" : "password"} value={form.api_secret} autoComplete="new-password" spellCheck={false} disabled={credLoading}
                    onChange={(e) => setForm({ ...form, api_secret: e.target.value })} placeholder={credLoading ? "Loading…" : "Delta API secret"} />
                  <button type="button" onClick={() => setShowSecret((v) => !v)} title={showSecret ? "Hide secret" : "Show secret"}
                    className="absolute right-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-muted transition-colors hover:bg-surface-alt hover:text-primary">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className="h-[18px] w-[18px]">
                      <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" />{!showSecret && <path d="M3 3l18 18" />}
                    </svg>
                  </button>
                </span>
              </label>
              {form.id && (
                <label className="flex cursor-pointer items-center justify-between rounded-xl border border-border px-3.5 py-2.5 text-[13px] font-semibold text-heading">
                  Enabled <span className="text-[11.5px] font-normal text-muted">(disabled accounts disappear from PnL Analysis)</span>
                  <input type="checkbox" className="h-4 w-4 accent-primary" checked={form.enabled} onChange={(e) => setForm({ ...form, enabled: e.target.checked })} />
                </label>
              )}
              <p className="rounded-xl bg-surface-alt/60 px-3 py-2 text-[12px] text-body">{form.id ? "Change the key or secret only if you created a new one on Delta. " : ""}After saving, a new or changed key is tested against Delta automatically.</p>
              {formError && <p className="rounded-xl bg-red-500/10 px-3 py-2 text-[13px] text-red-500">{formError}</p>}
            </div>
            <div className="flex justify-end gap-2 rounded-b-3xl border-t border-border bg-surface-alt/40 px-6 py-4">
              <button type="button" className="nx-btn nx-btn-outline h-10 px-5 text-[13px]" onClick={() => setForm(null)} disabled={saving}>Cancel</button>
              <button type="button" className="nx-btn nx-btn-primary h-10 px-6 text-[13px]" onClick={save} disabled={saving || !valid}>{saving ? "Saving…" : form.id ? "Save" : "Add account"}</button>
            </div>
          </div>
        )}
      </Modal>

      <Modal isOpen={!!confirmDelete} onClose={() => setConfirmDelete(null)} className="m-4 max-w-[420px]">
        {confirmDelete && (
          <div className="p-6">
            <h2 className="font-heading text-[17px] font-bold text-heading">Delete {confirmDelete.name}?</h2>
            <p className="mt-2 text-[13px] text-body">The API key and secret are removed from the server and the account disappears from PnL Analysis. Nothing changes on Delta itself.</p>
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
