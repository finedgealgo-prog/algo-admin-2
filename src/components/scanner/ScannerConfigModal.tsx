// ScannerConfigModal.tsx
// ──────────────────────
// finEdge Scanner configuration, one form for both scopes:
//   • global      → applies to every investor  (PUT /scanner/access/settings)
//   • investor    → that investor only; whatever is set here REPLACES the global value
//                   (PUT /scanner/access/users/{id}); "Use global" removes the override.
// Two features are configured: backtest credits (daily reset, or one-time and never reset) and
// the number of portfolios an investor may keep (off = unlimited, the default).
// Backend: algo.scanner scanner/credits.py
import { useEffect, useState } from "react";
import { Modal } from "../ui/modal";
import { authFetch } from "../../utils/authGuard";
import { SCANNER_API_BASE } from "../../utils/scannerAccess";

export type CreditMode = "daily" | "one_time";
export interface ScannerSettings {
  daily_credits: number; credit_mode: CreditMode; investor_scanner_enabled: boolean;
  portfolio_limit_enabled: boolean; portfolio_limit: number;
  eod_score_enabled: boolean; portfolio_menu_enabled: boolean;
}
export interface ScannerAccessRow {
  user_id: string; scanner_enabled: boolean;
  scanner_daily_credits: number | null; scanner_credit_mode: CreditMode | null;
  effective_daily_credits: number; effective_credit_mode: CreditMode; used_today: number;
  scanner_portfolio_limit_enabled: boolean | null; scanner_portfolio_limit: number | null;
  effective_portfolio_enabled: boolean; effective_portfolio_limit: number; portfolio_count: number;
  scanner_eod_enabled: boolean | null; scanner_portfolio_menu_enabled: boolean | null;
  effective_eod_enabled: boolean; effective_portfolio_menu_enabled: boolean;
}
export type ScannerTarget = { kind: "global" } | { kind: "investor"; id: string; name: string };

const MODES: { value: CreditMode; label: string; hint: string }[] = [
  { value: "daily", label: "Daily reset", hint: "Credits refill every day at 12:00 AM IST" },
  { value: "one_time", label: "One time", hint: "A fixed total, never refilled" },
];

const inputCls = "block h-10 w-full rounded-xl border border-border bg-surface-alt/50 px-3.5 text-sm text-heading transition focus:border-primary focus:bg-card focus:outline-none focus:ring-4 focus:ring-primary/15 disabled:opacity-50";

async function readError(res: Response) {
  try { const b = await res.json(); return typeof b?.detail === "string" ? b.detail : `HTTP ${res.status}`; } catch { return `HTTP ${res.status}`; }
}

function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} onClick={() => onChange(!checked)}
      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition ${checked ? "bg-primary" : "bg-surface-alt ring-1 ring-inset ring-border"}`}>
      <span className={`inline-block size-5 rounded-full bg-white shadow transition ${checked ? "translate-x-[22px]" : "translate-x-0.5"}`} />
    </button>
  );
}

function Section({ title, hint, children, right }: { title: string; hint?: string; children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-border p-4">
      <div className="mb-3 flex items-start justify-between gap-3">
        <div>
          <div className="text-[10.5px] font-bold uppercase tracking-[0.14em] text-primary">{title}</div>
          {hint && <p className="mt-0.5 text-[12px] text-muted">{hint}</p>}
        </div>
        {right}
      </div>
      {children}
    </div>
  );
}

function ModePicker({ value, onChange, disabled }: { value: CreditMode; onChange: (m: CreditMode) => void; disabled?: boolean }) {
  return (
    <div className="grid grid-cols-2 gap-2">
      {MODES.map((m) => (
        <button key={m.value} type="button" disabled={disabled} onClick={() => onChange(m.value)}
          className={`rounded-xl border px-3 py-2 text-left transition disabled:opacity-50 ${value === m.value ? "border-primary bg-primary/10" : "border-border hover:border-primary/50"}`}>
          <span className="block text-[13px] font-semibold text-heading">{m.label}</span>
          <span className="block text-[11.5px] text-muted">{m.hint}</span>
        </button>
      ))}
    </div>
  );
}

const num = (s: string) => (s === "" ? 0 : Number(s.replace(/\D/g, "").slice(0, 6)));

export default function ScannerConfigModal({ target, settings, access, onClose, onSaved }: {
  target: ScannerTarget | null; settings: ScannerSettings | null; access?: ScannerAccessRow;
  onClose: () => void; onSaved: () => void;
}) {
  const isGlobal = target?.kind === "global";
  const [menu, setMenu] = useState(false);
  const [credMode, setCredMode] = useState<CreditMode>("daily");
  const [credits, setCredits] = useState("20");
  const [ownCredits, setOwnCredits] = useState(false); // investor: custom credits instead of global
  const [pfOn, setPfOn] = useState(false);
  const [pfCount, setPfCount] = useState("5");
  const [ownPf, setOwnPf] = useState(false); // investor: custom portfolio cap instead of global
  const [eodOn, setEodOn] = useState(false);
  const [pfMenuOn, setPfMenuOn] = useState(false);
  const [ownMenus, setOwnMenus] = useState(false); // investor: custom menus instead of global
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!target || !settings) return;
    setError("");
    if (target.kind === "global") {
      setMenu(settings.investor_scanner_enabled);
      setEodOn(settings.eod_score_enabled); setPfMenuOn(settings.portfolio_menu_enabled);
      setCredMode(settings.credit_mode); setCredits(String(settings.daily_credits));
      setPfOn(settings.portfolio_limit_enabled); setPfCount(String(settings.portfolio_limit || 5));
      return;
    }
    const a = access;
    setMenu(!!a?.scanner_enabled);
    const ownM = a?.scanner_eod_enabled != null || a?.scanner_portfolio_menu_enabled != null;
    setOwnMenus(ownM);
    setEodOn(ownM ? !!a?.effective_eod_enabled : settings.eod_score_enabled);
    setPfMenuOn(ownM ? !!a?.effective_portfolio_menu_enabled : settings.portfolio_menu_enabled);
    const own = a?.scanner_daily_credits != null;
    setOwnCredits(own);
    setCredMode(own ? (a?.scanner_credit_mode ?? settings.credit_mode) : settings.credit_mode);
    setCredits(String(own ? a!.scanner_daily_credits : settings.daily_credits));
    const ownLimit = a?.scanner_portfolio_limit_enabled != null;
    setOwnPf(ownLimit);
    setPfOn(ownLimit ? !!a!.scanner_portfolio_limit_enabled : settings.portfolio_limit_enabled);
    setPfCount(String(ownLimit ? a!.scanner_portfolio_limit || 5 : settings.portfolio_limit || 5));
  }, [target, settings, access]);

  if (!target || !settings) return <Modal isOpen={false} onClose={onClose}>{null}</Modal>;

  const menusEditable = isGlobal || ownMenus;
  const creditsEditable = isGlobal || ownCredits;
  const pfEditable = isGlobal || ownPf;
  const pfInvalid = pfEditable && pfOn && num(pfCount) < 1;

  const save = async () => {
    setSaving(true);
    setError("");
    try {
      let res: Response;
      if (target.kind === "global") {
        res = await authFetch(`${SCANNER_API_BASE}/access/settings`, {
          method: "PUT", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            investor_scanner_enabled: menu, credit_mode: credMode, daily_credits: num(credits),
            portfolio_limit_enabled: pfOn, portfolio_limit: pfOn ? num(pfCount) : settings.portfolio_limit,
            eod_score_enabled: eodOn, portfolio_menu_enabled: pfMenuOn,
          }),
        });
      } else {
        res = await authFetch(`${SCANNER_API_BASE}/access/users/${target.id}`, {
          method: "PUT", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            scanner_enabled: menu,
            ...(ownMenus ? { eod_score_enabled: eodOn, portfolio_menu_enabled: pfMenuOn } : { clear_menus: true }),
            ...(ownCredits ? { credit_mode: credMode, daily_credits: num(credits) } : { clear_daily_credits: true }),
            ...(ownPf ? { portfolio_limit_enabled: pfOn, portfolio_limit: pfOn ? num(pfCount) : 0 } : { clear_portfolio: true }),
          }),
        });
      }
      if (!res.ok) throw new Error(await readError(res));
      onSaved();
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  const globalCredits = `${settings.daily_credits} ${settings.credit_mode === "daily" ? "per day" : "one time"}`;
  const globalPf = settings.portfolio_limit_enabled ? `${settings.portfolio_limit} portfolios` : "unlimited portfolios";

  return (
    <Modal isOpen onClose={() => !saving && onClose()} className="m-4 max-w-[520px]"
      closeButtonClassName="-right-3! -top-3! sm:-right-3.5! sm:-top-3.5! flex h-10 w-10 items-center justify-center rounded-full border border-border bg-card text-heading shadow-[0_10px_24px_-8px_rgba(1,19,22,0.45)] transition-all duration-300 hover:rotate-90 hover:border-primary hover:bg-primary hover:text-white">
      <div>
        <div className="relative overflow-hidden rounded-t-3xl border-b border-border px-6 pb-4 pt-5">
          <span aria-hidden className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-primary via-[#4cc3d6] to-accent" />
          <div className="text-[10.5px] font-bold uppercase tracking-[0.14em] text-primary">finEdge Scanner config</div>
          <h2 className="font-heading text-[17px] font-bold text-heading">{isGlobal ? "All investors (global)" : target.name}</h2>
          <p className="mt-1 text-[12px] text-muted">
            {isGlobal ? "Applies to every investor, except those you configured individually." : "Overrides the global config for this investor only."}
          </p>
        </div>

        <div className="grid max-h-[65vh] gap-4 overflow-y-auto px-6 py-5">
          <Section title="Access"
            hint={isGlobal ? "Master switch. When off, no investor sees the scanner." : settings.investor_scanner_enabled ? "Show the scanner menu to this investor." : "The global master switch is off — turn it on under “All investors” too."}
            right={<Switch label="Scanner menu" checked={menu} onChange={setMenu} />}>
            <span className={`text-[12px] font-semibold ${menu ? "text-primary" : "text-muted"}`}>{menu ? "Scanner visible" : "Scanner hidden"}</span>
          </Section>

          <Section title="Menus" hint="Backtest is always shown. Choose the other scanner menus this investor can open."
            right={!isGlobal && (
              <label className="flex cursor-pointer items-center gap-2 text-[12px] font-semibold text-heading">
                Custom
                <Switch label="Custom menus" checked={ownMenus} onChange={setOwnMenus} />
              </label>
            )}>
            {!isGlobal && !ownMenus && <p className="mb-3 rounded-lg bg-surface-alt px-3 py-2 text-[12px] text-muted">Using global: <b className="text-heading">EOD Score {settings.eod_score_enabled ? "on" : "off"} · Portfolio {settings.portfolio_menu_enabled ? "on" : "off"}</b></p>}
            <div className={`grid gap-2 ${menusEditable ? "" : "pointer-events-none opacity-50"}`}>
              {([["EOD Score", eodOn, setEodOn], ["Portfolio", pfMenuOn, setPfMenuOn]] as const).map(([label, on, set]) => (
                <div key={label} className="flex items-center justify-between rounded-xl border border-border px-3.5 py-2.5">
                  <span className="text-[13px] font-semibold text-heading">{label}</span>
                  <Switch label={`${label} menu`} checked={on} onChange={set} />
                </div>
              ))}
            </div>
          </Section>

          <Section title="Backtest credits" hint="Each backtest uses 1 credit."
            right={!isGlobal && (
              <label className="flex cursor-pointer items-center gap-2 text-[12px] font-semibold text-heading">
                Custom
                <Switch label="Custom credits" checked={ownCredits} onChange={setOwnCredits} />
              </label>
            )}>
            {!isGlobal && !ownCredits && <p className="mb-3 rounded-lg bg-surface-alt px-3 py-2 text-[12px] text-muted">Using global: <b className="text-heading">{globalCredits}</b></p>}
            <div className={creditsEditable ? "" : "pointer-events-none opacity-50"}>
              <ModePicker value={credMode} onChange={setCredMode} disabled={!creditsEditable} />
              <label className="mt-3 block text-[12px] font-semibold text-heading">
                {credMode === "daily" ? "Credits per day" : "Total credits"}
                <input className={`${inputCls} mt-1.5`} inputMode="numeric" disabled={!creditsEditable} value={credits} onChange={(e) => setCredits(e.target.value.replace(/\D/g, "").slice(0, 6))} />
              </label>
            </div>
            {!isGlobal && access && <p className="mt-2 text-[11.5px] tabular-nums text-muted">Used {access.used_today} of {access.effective_daily_credits}{access.effective_credit_mode === "daily" ? " today" : " in total"}</p>}
          </Section>

          <Section title="Portfolios" hint="How many portfolios can be kept. Off = unlimited (default)."
            right={!isGlobal && (
              <label className="flex cursor-pointer items-center gap-2 text-[12px] font-semibold text-heading">
                Custom
                <Switch label="Custom portfolio limit" checked={ownPf} onChange={setOwnPf} />
              </label>
            )}>
            {!isGlobal && !ownPf && <p className="mb-3 rounded-lg bg-surface-alt px-3 py-2 text-[12px] text-muted">Using global: <b className="text-heading">{globalPf}</b></p>}
            <div className={pfEditable ? "" : "pointer-events-none opacity-50"}>
              <div className="flex items-center justify-between rounded-xl border border-border px-3.5 py-2.5">
                <span className="text-[13px] font-semibold text-heading">Limit portfolios
                  <span className="block text-[11.5px] font-normal text-muted">{pfOn ? "Only the number below can be kept" : "Unlimited"}</span>
                </span>
                <Switch label="Limit portfolios" checked={pfOn} onChange={setPfOn} />
              </div>
              <label className={`mt-3 block text-[12px] font-semibold text-heading ${pfOn ? "" : "opacity-50"}`}>
                Maximum portfolios
                <input className={`${inputCls} mt-1.5`} inputMode="numeric" disabled={!pfEditable || !pfOn} placeholder="Unlimited" value={pfOn ? pfCount : ""} onChange={(e) => setPfCount(e.target.value.replace(/\D/g, "").slice(0, 6))} />
              </label>
            </div>
            {!isGlobal && access && <p className="mt-2 text-[11.5px] tabular-nums text-muted">Has {access.portfolio_count} saved{access.effective_portfolio_enabled ? ` of ${access.effective_portfolio_limit}` : ""}</p>}
          </Section>

          {error && <p className="rounded-xl bg-red-500/10 px-3 py-2 text-[13px] text-red-500">{error}</p>}
        </div>

        <div className="flex justify-end gap-2 rounded-b-3xl border-t border-border bg-surface-alt/40 px-6 py-4">
          <button type="button" className="nx-btn nx-btn-outline h-10 px-5 text-[13px]" onClick={onClose} disabled={saving}>Cancel</button>
          <button type="button" className="nx-btn nx-btn-primary h-10 px-6 text-[13px]" onClick={save} disabled={saving || pfInvalid || (creditsEditable && credits === "")}>{saving ? "Saving…" : "Save"}</button>
        </div>
      </div>
    </Modal>
  );
}
