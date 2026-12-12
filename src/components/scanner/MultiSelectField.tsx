import { useEffect, useRef, useState } from "react";
import InfoTip from "./InfoTip";
import { Check, ChevronDown } from "lucide-react";
import { SBT_INPUT } from "./FormParts";

export default function MultiSelectField({ label, required, options, value, placeholder, onChange, className = "sm:col-span-2" }: {
  label: string;
  required?: boolean;
  options: { label: string; value: string }[];
  value: string[];
  placeholder: string;
  onChange: (value: string[]) => void;
  /** grid span; full width by default */
  className?: string;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const selected = options.filter((option) => value.includes(option.value)).map((option) => option.label);
  const allSelected = options.length > 0 && value.length === options.length;
  const triggerLabel = selected.length
    ? selected.length <= 2 ? selected.join(", ") : `${selected.slice(0, 2).join(", ")} +${selected.length - 2}`
    : placeholder;

  useEffect(() => {
    const handlePointerDown = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) setIsOpen(false);
    };
    document.addEventListener("mousedown", handlePointerDown);
    return () => document.removeEventListener("mousedown", handlePointerDown);
  }, []);

  const row = (key: string, text: string, checked: boolean, toggle: () => void) => (
    <button
      key={key}
      type="button"
      role="option"
      aria-selected={checked}
      onClick={toggle}
      className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13.5px] transition hover:bg-primary/[0.08] ${checked ? "bg-primary/12 font-semibold text-primary" : "font-medium text-heading"}`}
    >
      <span className={`flex size-[18px] shrink-0 items-center justify-center rounded-md border ${checked ? "border-primary bg-primary text-white" : "border-border bg-card"}`}>
        {checked ? <Check className="size-3" strokeWidth={3} aria-hidden="true" /> : null}
      </span>
      {text}
    </button>
  );

  return (
    <div className={`relative ${className}`} ref={rootRef}>
      <span className="mb-1.5 block text-[11.5px] font-semibold uppercase tracking-[0.04em] text-muted">
        {label}
        {required ? <span className="ml-0.5 text-red-500">*</span> : null}
        <InfoTip label={label} className="ml-1 -translate-y-px" />
      </span>
      <button type="button" aria-expanded={isOpen} onClick={() => setIsOpen((open) => !open)} className={`${SBT_INPUT} flex items-center justify-between gap-3 text-left`}>
        <span className={`truncate ${selected.length ? "" : "text-muted"}`}>{triggerLabel}</span>
        <ChevronDown className={`size-4 shrink-0 text-muted transition-transform ${isOpen ? "rotate-180" : ""}`} aria-hidden="true" />
      </button>
      {isOpen ? (
        <div className="absolute inset-x-0 top-full z-30 mt-1.5 overflow-hidden rounded-[10px] border border-border bg-card shadow-[0_18px_40px_-18px_rgba(1,19,22,0.45)]">
          <div className="border-b border-border bg-surface p-1.5">
            {row("__all__", "Select All", allSelected, () => onChange(allSelected ? [] : options.map((o) => o.value)))}
          </div>
          <div className="max-h-[260px] overflow-auto p-1.5 [scrollbar-width:thin]" role="listbox" aria-multiselectable="true">
            {options.map((o) => row(o.value, o.label, value.includes(o.value), () =>
              onChange(value.includes(o.value) ? value.filter((v) => v !== o.value) : [...value, o.value])))}
          </div>
        </div>
      ) : null}
    </div>
  );
}
