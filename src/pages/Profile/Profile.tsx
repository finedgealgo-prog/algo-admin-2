import { useState } from "react";
import { Eye, EyeOff, KeyRound, Mail, Phone, ShieldCheck, UserRound } from "lucide-react";
import PageMeta from "../../components/common/PageMeta";
import StatusToast, { type ToastMessage } from "../../components/common/StatusToast";
import { useAuth } from "../../context/AuthContext";
import { authFetch } from "../../utils/authGuard";

// My Profile: the logged-in user's details and a password change (old password + new password).
// Backend: algo-2_0 api/routers/auth.py  POST /algo/auth/change-password
const ALGO2 = ((import.meta.env.VITE_ALGO2_API_BASE_URL as string) || "http://localhost:8010").replace(/\/+$/, "");

const inputCls = "block h-11 w-full rounded-xl border border-border bg-surface-alt/50 px-3.5 pr-11 text-sm text-heading transition focus:border-primary focus:bg-card focus:outline-none focus:ring-4 focus:ring-primary/15";

function PasswordField({ label, value, onChange, autoComplete, hint }: { label: string; value: string; onChange: (v: string) => void; autoComplete: string; hint?: string }) {
  const [show, setShow] = useState(false);
  return (
    <label className="block text-[12px] font-semibold text-heading">{label}
      <span className="relative mt-1.5 block">
        <input className={inputCls} type={show ? "text" : "password"} value={value} autoComplete={autoComplete} onChange={(e) => onChange(e.target.value)} />
        <button type="button" onClick={() => setShow((s) => !s)} aria-label={show ? "Hide password" : "Show password"}
          className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-muted hover:text-heading">
          {show ? <EyeOff className="size-4" aria-hidden="true" /> : <Eye className="size-4" aria-hidden="true" />}
        </button>
      </span>
      {hint ? <span className="mt-1 block text-[11.5px] font-normal text-muted">{hint}</span> : null}
    </label>
  );
}

function Detail({ icon: Icon, label, value }: { icon: typeof UserRound; label: string; value: string }) {
  return (
    <div className="flex items-center gap-3 rounded-xl border border-border px-4 py-3">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary"><Icon className="size-4" aria-hidden="true" /></span>
      <div className="min-w-0">
        <div className="text-[11px] font-semibold uppercase tracking-wide text-muted">{label}</div>
        <div className="truncate text-[14px] font-semibold text-heading">{value || "—"}</div>
      </div>
    </div>
  );
}

export default function Profile() {
  const { user } = useAuth();
  const [oldPassword, setOldPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState<ToastMessage | null>(null);

  const roleLabel = user?.is_admin ? "Admin" : user?.role === "subadmin" ? "Sub-admin" : user?.role === "investor" ? "Investor" : "User";
  const mismatch = confirm !== "" && confirm !== newPassword;
  const canSave = !!oldPassword && newPassword.length >= 6 && newPassword === confirm && newPassword !== oldPassword && !saving;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSave) return;
    setSaving(true);
    setError("");
    try {
      const res = await authFetch(`${ALGO2}/algo/auth/change-password`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ old_password: oldPassword, new_password: newPassword }),
      });
      if (!res.ok) {
        let msg = `HTTP ${res.status}`;
        try { const b = await res.json(); if (typeof b?.detail === "string") msg = b.detail; } catch { /* keep status */ }
        throw new Error(msg);
      }
      setOldPassword(""); setNewPassword(""); setConfirm("");
      setNotice({ id: Date.now(), variant: "success", message: "Password changed. Use the new password next time you sign in." });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <PageMeta title="My Profile | FinEdgeAlgo" description="Your account details and password" />
      <StatusToast toast={notice} onClose={() => setNotice(null)} />
      <div className="mx-auto w-full max-w-3xl space-y-5 font-body">
        <div className="nx-fade-up">
          <h1 className="font-heading text-2xl font-extrabold tracking-tight text-heading">My Profile</h1>
          <p className="text-[13px] text-muted">Your account details and password.</p>
        </div>

        <section className="nx-fade-up rounded-xl border border-border bg-card p-5 shadow-[0_1px_2px_rgba(16,24,40,0.05)]">
          <div className="mb-4 flex items-center gap-3.5">
            <span className="flex size-14 items-center justify-center rounded-full bg-gradient-to-br from-primary to-[#4cc3d6] font-heading text-xl font-bold text-white">
              {(user?.name || user?.mobile || "U").trim().charAt(0).toUpperCase()}
            </span>
            <div>
              <div className="font-heading text-[17px] font-bold text-heading">{user?.name || "User"}</div>
              <span className="rounded-full bg-primary/10 px-2.5 py-0.5 text-[11px] font-bold uppercase text-primary">{roleLabel}</span>
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Detail icon={UserRound} label="Name" value={user?.name ?? ""} />
            <Detail icon={Phone} label="Phone number" value={user?.mobile ? `+91 ${user.mobile}` : ""} />
            <div className="sm:col-span-2"><Detail icon={Mail} label="Email" value={user?.email ?? ""} /></div>
          </div>
        </section>

        <section className="nx-fade-up rounded-xl border border-border bg-card p-5 shadow-[0_1px_2px_rgba(16,24,40,0.05)]">
          <div className="mb-4 flex items-center gap-2.5">
            <span className="flex size-9 items-center justify-center rounded-lg bg-primary/10 text-primary"><KeyRound className="size-[18px]" aria-hidden="true" /></span>
            <div>
              <h2 className="font-heading text-[16px] font-bold text-heading">Change password</h2>
              <p className="text-[12px] text-muted">Enter your old password, then the new one.</p>
            </div>
          </div>
          <form onSubmit={submit} className="grid gap-4 sm:max-w-md">
            <PasswordField label="Old password" value={oldPassword} onChange={setOldPassword} autoComplete="current-password" />
            <PasswordField label="New password" value={newPassword} onChange={setNewPassword} autoComplete="new-password" hint="At least 6 characters." />
            <PasswordField label="Confirm new password" value={confirm} onChange={setConfirm} autoComplete="new-password" />
            {mismatch && <p className="-mt-2 text-[12px] text-red-500">The two new passwords don’t match.</p>}
            {newPassword !== "" && newPassword === oldPassword && <p className="-mt-2 text-[12px] text-red-500">The new password must be different from the old one.</p>}
            {error && <p className="rounded-xl bg-red-500/10 px-3 py-2 text-[13px] text-red-500">{error}</p>}
            <div>
              <button type="submit" disabled={!canSave} className="nx-btn nx-btn-primary inline-flex h-11 items-center gap-2 px-6 text-[13px] disabled:cursor-not-allowed disabled:opacity-50">
                <ShieldCheck className="size-4" aria-hidden="true" /> {saving ? "Saving…" : "Change password"}
              </button>
            </div>
          </form>
        </section>
      </div>
    </>
  );
}
