// LoadingCard.tsx — the dashed "spinner + title + hint" loading card (same look as the scanner backtest's
// "Running backtest…" placeholder), used by the Crypto PnL Analysis page and its Daily Report.
import { Loader2 } from "lucide-react";

export default function LoadingCard({ title, hint }: { title: string; hint: string }) {
  return (
    <div className="nx-fade-up flex flex-col items-center gap-2 rounded-xl border border-dashed border-border bg-card px-4 py-14 text-center">
      <span className="flex size-12 items-center justify-center rounded-xl bg-primary/10 text-primary">
        <Loader2 className="size-6 animate-spin" aria-hidden="true" />
      </span>
      <p className="font-heading text-[15px] font-bold text-heading">{title}</p>
      <p className="text-[13px] text-muted">{hint}</p>
    </div>
  );
}
