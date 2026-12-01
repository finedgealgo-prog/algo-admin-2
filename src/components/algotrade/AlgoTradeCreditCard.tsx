import type React from "react";

// Shared visual design for AlgoTrade Subscription cards (Live Trade /
// Fast-Forward / Forward Test) — used by both the public /plan/algo-trade
// page and the admin AlgoTrade Subscription tab, so the two never drift
// apart. Only the CTA differs (Buy vs Edit), passed in by the caller.
//
// Backed by its own dedicated collections (algotrade_subscription_plans /
// algotrade_user_subscriptions) — not the generic feature_subscription_plans
// system used by Trade/Scanner/Signal/All-Access — so this type is its own,
// not a reuse of Admin/FeaturePlans.tsx's FeaturePlan.

export interface AlgoTradePlan {
  plan_id: string;
  tier: string;
  label: string;
  validity_days: number;
  price_inr: number;
  save_percent: number | null;
  effective_per_month: number | null;
  includes: string[];
  excludes: string[];
  sort_order: number;
  is_active: boolean;
  active_subscribers?: number;
}

export interface AlgoTradeChrome {
  badge: string;
  tagline: string;
  accent: { hex: string; border: string; light: string };
}

const TIER_CHROME: Record<string, AlgoTradeChrome> = {
  live_trade: {
    badge: "Tick-by-Tick",
    tagline: "Real broker execution on live market data",
    accent: { hex: "#2962ff", border: "border-primary", light: "bg-primary/8" },
  },
  fast_forward: {
    badge: "Tick-by-Tick (Simulated)",
    tagline: "Tick-driven simulation — its own credit pool",
    accent: { hex: "#26a69a", border: "border-primary", light: "bg-primary/8" },
  },
  forward_test: {
    badge: "30 Second Engine",
    tagline: "Lightweight polling — the most economical option",
    accent: { hex: "#f59e0b", border: "border-amber-500", light: "bg-amber-500/8" },
  },
};
const DEFAULT_CHROME: AlgoTradeChrome = { badge: "", tagline: "", accent: { hex: "#6b7280", border: "border-border", light: "bg-muted/8" } };

export function getAlgoTradeChrome(tier: string): AlgoTradeChrome {
  return TIER_CHROME[tier] ?? DEFAULT_CHROME;
}

export function resolveAlgoTradeValidityLabel(days: number): string {
  switch (days) {
    case 30: return "1 Month";
    case 90: return "3 Months";
    case 180: return "6 Months";
    case 365: return "1 Year";
    default: return `${days} days`;
  }
}

export function AlgoTradeCreditCard({ plan, cta, headerExtra }: { plan: AlgoTradePlan; cta: React.ReactNode; headerExtra?: React.ReactNode }) {
  const chrome = getAlgoTradeChrome(plan.tier);

  return (
    <div className={`flex flex-col rounded-2xl border-2 ${chrome.accent.border} bg-card shadow-sm transition-all duration-200 hover:shadow-lg`}>
      {/* Coloured header strip */}
      <div className={`rounded-t-[14px] px-6 pb-5 pt-7 ${chrome.accent.light}`}>
        <div className="flex items-center justify-between gap-2">
          {chrome.badge && (
            <span
              style={{ color: chrome.accent.hex }}
              className="inline-block rounded-full bg-card px-3 py-1 text-[11px] font-bold shadow-sm"
            >
              {chrome.badge}
            </span>
          )}
          {headerExtra}
        </div>
        <h3 className="mt-3 text-lg font-bold text-heading">{plan.label}</h3>
        {chrome.tagline && <p className="mt-1 text-xs text-muted">{chrome.tagline}</p>}

        <div className="mt-4 flex items-baseline gap-1">
          <span className="text-4xl font-extrabold tracking-tight text-heading">
            ₹{plan.price_inr.toLocaleString("en-IN")}
          </span>
          <span className="text-base font-medium text-muted">
            / {resolveAlgoTradeValidityLabel(plan.validity_days)}
          </span>
        </div>
        <p className="mt-0.5 text-xs text-muted">+18% GST at checkout</p>

        {cta}
      </div>

      {/* Bullet list */}
      {(plan.includes.length > 0 || plan.excludes.length > 0) && (
        <div className="px-6 pb-6 pt-2">
          {plan.includes.map((b) => (
            <div key={b} className="flex items-start gap-3 border-b border-border py-3 last:border-0">
              <svg style={{ color: chrome.accent.hex }} className="mt-0.5 h-4 w-4 shrink-0" viewBox="0 0 20 20" fill="currentColor">
                <path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" />
              </svg>
              <span className="flex-1 text-sm leading-snug text-body">{b}</span>
            </div>
          ))}
          {plan.excludes.map((x) => (
            <div key={x} className="flex items-start gap-3 border-b border-border py-3 last:border-0">
              <svg className="mt-0.5 h-4 w-4 shrink-0 text-muted" viewBox="0 0 20 20" fill="currentColor">
                <path fillRule="evenodd" d="M4.293 4.293a1 1 0 011.414 0L10 8.586l4.293-4.293a1 1 0 111.414 1.414L11.414 10l4.293 4.293a1 1 0 01-1.414 1.414L10 11.414l-4.293 4.293a1 1 0 01-1.414-1.414L8.586 10 4.293 5.707a1 1 0 010-1.414z" clipRule="evenodd" />
              </svg>
              <span className="flex-1 text-sm leading-snug text-muted line-through">{x}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function AlgoTradeCreditCardSkeleton() {
  return (
    <div className="flex flex-col rounded-2xl border-2 border-border bg-card shadow-sm">
      <div className="rounded-t-[14px] px-6 pb-5 pt-7">
        <div className="h-4 w-24 animate-pulse rounded-full bg-surface-alt" />
        <div className="mt-3 h-5 w-32 animate-pulse rounded bg-surface-alt" />
        <div className="mt-4 h-10 w-28 animate-pulse rounded bg-surface-alt" />
        <div className="mt-4 h-10 w-full animate-pulse rounded bg-surface-alt" />
      </div>
      <div className="space-y-3 px-6 py-4">
        {[1, 2, 3].map((i) => (
          <div key={i} className="h-3 w-full animate-pulse rounded bg-surface-alt" />
        ))}
      </div>
    </div>
  );
}
