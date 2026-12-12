// FormParts.tsx
// ─────────────
// Form building blocks shared by the scanner pages (Backtest, EOD Score).
// Nexora tokens: light/dark follow ThemeContext.
import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import InfoTip from "./InfoTip";

export const SBT_INPUT =
  "h-10 w-full rounded-lg border border-border bg-card px-3 text-sm text-heading outline-none transition placeholder:text-muted hover:border-primary/50 focus:border-primary focus:ring-4 focus:ring-primary/15 disabled:cursor-not-allowed disabled:bg-surface disabled:opacity-60";
// Theme dropdown (components/form/Select: portal menu, keyboard, Nexora colours), sized like the inputs.
export const SBT_SELECT_PROPS = {
  className: "h-10! min-h-10 rounded-lg! px-3! text-sm shadow-none! hover:border-primary/50 focus:border-primary! focus:ring-4! focus:ring-primary/15!",
  menuClassName: "p-1.5 shadow-[0_18px_40px_-18px_rgba(1,19,22,0.45)]",
  optionClassName: "rounded-lg py-2.5",
  selectedOptionClassName: "rounded-lg py-2.5",
} as const;
export function ToggleSwitch({ checked, onChange, label, disabled }: { checked: boolean; onChange: (value: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      aria-disabled={disabled || undefined}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors focus:outline-none focus-visible:ring-4 focus-visible:ring-primary/20 disabled:cursor-not-allowed disabled:opacity-50 ${checked ? "bg-primary" : "bg-border"}`}
    >
      <span className={`inline-block size-5 rounded-full bg-white shadow transition-transform ${checked ? "translate-x-[22px]" : "translate-x-0.5"}`} />
    </button>
  );
}

export function FormSection({
  icon: Icon, title, hint, toggle, className = "", children,
}: {
  icon: LucideIcon;
  title: string;
  hint?: string;
  toggle?: { checked: boolean; onChange: (value: boolean) => void; label: string; disabled?: boolean };
  className?: string;
  children: ReactNode;
}) {
  const off = toggle ? !toggle.checked : false;
  return (
    <div className={`rounded-xl border border-border bg-surface/60 p-4 transition ${toggle?.checked ? "ring-1 ring-primary/25" : ""} ${className}`}>
      <div className="mb-3.5 flex items-start justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className={`flex size-8 items-center justify-center rounded-lg ${off ? "bg-border/60 text-muted" : "bg-primary/12 text-primary"}`}>
            <Icon className="size-4" aria-hidden="true" />
          </span>
          <div>
            <h4 className="inline-flex items-center gap-1.5 font-heading text-sm font-semibold text-heading">{title}<InfoTip label={title} /></h4>
            {hint ? <p className="text-[11.5px] text-muted">{hint}</p> : null}
          </div>
        </div>
        {toggle ? (
          <div className="flex items-center gap-2">
            <span className={`text-[11px] font-semibold uppercase tracking-wide ${toggle.checked ? "text-primary" : "text-muted"}`}>{toggle.checked ? "On" : "Off"}</span>
            <ToggleSwitch checked={toggle.checked} onChange={toggle.onChange} label={toggle.label} disabled={toggle.disabled} />
          </div>
        ) : null}
      </div>
      <div className={`grid gap-3 sm:grid-cols-2 ${off ? "opacity-60" : ""}`}>{children}</div>
    </div>
  );
}

export function FormField({
  label, required, prefix, suffix, className = "", children,
}: {
  label: string;
  required?: boolean;
  prefix?: string;
  suffix?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <label className={`block ${className}`}>
      <span className="mb-1.5 block text-[11.5px] font-semibold uppercase tracking-[0.04em] text-muted">
        {label}
        {required ? <span className="ml-0.5 text-red-500">*</span> : null}
        <InfoTip label={label} className="ml-1 -translate-y-px" />
      </span>
      <span className="relative block">
        {prefix ? <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm text-muted">{prefix}</span> : null}
        {children}
        {suffix ? <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-muted">{suffix}</span> : null}
      </span>
    </label>
  );
}
