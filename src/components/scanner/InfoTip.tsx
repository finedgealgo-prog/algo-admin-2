// InfoTip.tsx
// ───────────
// Small "i" icon that explains a field on hover / keyboard focus / tap. The bubble is portalled
// to <body> with fixed positioning, so cards with overflow hidden never clip it.
// Text comes from SCANNER_TIPS (keyed by the label) unless `text` is given.
import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Info } from "lucide-react";
import { SCANNER_TIPS } from "./scannerTips";

export default function InfoTip({ label, text, className = "" }: { label?: string; text?: string; className?: string }) {
  const tip = text ?? (label ? SCANNER_TIPS[label] : undefined);
  const btn = useRef<HTMLButtonElement>(null);
  const bubble = useRef<HTMLSpanElement>(null);
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState({ left: 0, top: 0, below: false });

  useLayoutEffect(() => {
    if (!open || !btn.current) return;
    const r = btn.current.getBoundingClientRect();
    const w = 260;
    const h = bubble.current?.offsetHeight ?? 60;
    const left = Math.min(Math.max(8, r.left + r.width / 2 - w / 2), window.innerWidth - w - 8);
    const below = r.top < h + 16;
    setPos({ left, top: below ? r.bottom + 8 : r.top - 8, below });
  }, [open]);

  if (!tip) return null;
  return (
    <>
      <button
        ref={btn}
        type="button"
        aria-label={`About ${label ?? "this field"}`}
        onMouseEnter={() => setOpen(true)}
        onMouseLeave={() => setOpen(false)}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onClick={(e) => { e.preventDefault(); e.stopPropagation(); setOpen((o) => !o); }}
        className={`inline-flex size-4 shrink-0 items-center justify-center rounded-full align-middle text-muted transition hover:text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 ${className}`}
      >
        <Info className="size-3.5" aria-hidden="true" />
      </button>
      {open && createPortal(
        <span
          ref={bubble}
          role="tooltip"
          style={{ position: "fixed", left: pos.left, top: pos.top, width: 260, transform: pos.below ? undefined : "translateY(-100%)", zIndex: 99999 }}
          className="pointer-events-none rounded-lg border border-border bg-card px-3 py-2 text-left text-[12px] font-normal normal-case leading-snug tracking-normal text-body shadow-[0_14px_32px_-12px_rgba(1,19,22,0.45)]"
        >
          {tip}
        </span>,
        document.body,
      )}
    </>
  );
}
