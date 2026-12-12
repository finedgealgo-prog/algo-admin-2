// PortfolioTrendPopup.tsx
// ───────────────────────
// The Portfolio Trend of one portfolio in a popup on the list page: the same result sections the
// portfolio's own page shows (KPI cards, monthly breakup, NAV chart, drawdown, day-wise P&L),
// plus the stocks held right now.
import { authFetch } from "../../utils/authGuard";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowRight, Loader2, X } from "lucide-react";
import PortfolioTrendPanel, { type PortfolioTrendResponse } from "./PortfolioTrendPanel";
import ActiveHoldings, { type Holding } from "./ActiveHoldings";

type Live = { idle_cash?: number; investments?: Holding[] };
const REFRESH_MS = 5000;

type Props = {
  title: string;
  /** trend endpoint of this portfolio */
  url: string;
  /** live detail endpoint of this portfolio: its holdings with current prices */
  liveUrl: string;
  onOpenFull: () => void;
  onClose: () => void;
};

export default function PortfolioTrendPopup({ title, url, liveUrl, onOpenFull, onClose }: Props) {
  const [data, setData] = useState<PortfolioTrendResponse | null>(null);
  const [error, setError] = useState("");
  const [live, setLive] = useState<Live | null>(null);
  const [liveError, setLiveError] = useState("");

  useEffect(() => {
    let active = true;
    let busy = false;
    const load = async () => {
      if (busy) return;
      busy = true;
      try {
        const response = await authFetch(liveUrl);
        const json = await response.json();
        if (!response.ok) throw new Error(json?.detail || "Unable to load holdings.");
        if (active) {
          setLive(json);
          setLiveError("");
        }
      } catch (loadError) {
        if (active) setLiveError(loadError instanceof Error ? loadError.message : "Unable to load holdings.");
      } finally {
        busy = false;
      }
    };
    void load();
    const timer = window.setInterval(load, REFRESH_MS);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [liveUrl]);

  useEffect(() => {
    let active = true;
    setData(null);
    setError("");
    (async () => {
      try {
        const response = await authFetch(url);
        const json = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(json?.detail || json?.message || "Unable to load portfolio trend.");
        if (active) setData(json as PortfolioTrendResponse);
      } catch (loadError) {
        if (active) setError(loadError instanceof Error ? loadError.message : "Unable to load portfolio trend.");
      }
    })();
    return () => { active = false; };
  }, [url]);

  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  return createPortal(
    <div className="fixed inset-0 z-[65] flex items-center justify-center bg-[rgba(1,19,22,0.55)] p-2 sm:p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Portfolio trend: ${title}`}
        className="flex max-h-full w-full max-w-[1700px] flex-col overflow-hidden rounded-2xl border border-border bg-surface text-heading shadow-[0_30px_70px_-30px_rgba(1,19,22,0.6)]"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="flex items-center justify-between gap-3 border-b border-border bg-card px-5 py-3">
          <div className="min-w-0">
            <h3 className="truncate font-heading text-base font-bold text-heading">{title}</h3>
            <p className="text-xs text-muted">Portfolio Trend</p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button type="button" onClick={onOpenFull} className="inline-flex h-9 items-center gap-2 rounded-lg border border-border px-3 text-[13px] font-semibold text-body transition hover:border-primary hover:text-primary">
              View Portfolio <ArrowRight className="size-4" aria-hidden="true" />
            </button>
            <button type="button" onClick={onClose} aria-label="Close" className="flex size-9 items-center justify-center rounded-full bg-primary/10 transition hover:bg-primary hover:text-white">
              <X className="size-4" aria-hidden="true" />
            </button>
          </div>
        </header>

        <div className="min-h-0 transform-gpu overflow-y-auto overscroll-contain scroll-smooth p-3 [scrollbar-width:thin] sm:p-5">
          {data ? (
            <PortfolioTrendPanel
              data={data}
              idleCash={live?.idle_cash}
              beforeReport={<ActiveHoldings investments={live ? live.investments ?? [] : null} error={liveError} />}
            />
          ) : (
            <div className="flex flex-col items-center gap-3 py-20 text-sm text-muted">
              {error ? <span className="text-red-500">{error}</span> : <><Loader2 className="size-7 animate-spin text-primary" aria-hidden="true" /> Loading trend…</>}
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
