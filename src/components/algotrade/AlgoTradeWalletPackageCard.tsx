import type React from "react";

// Visual design for the "Add credits to your Wallet" popup's package cards —
// backed by its own dedicated collection (algotrade_wallet_packages), not the
// per-tier algotrade_subscription_plans catalog AlgoTradeCreditCard renders.
// Credits bought here are universal and never expire (see SubscriptionContext's
// algoWalletBalance comment).

export interface AlgoTradeWalletPackage {
  package_id: string;
  label: string;
  price_inr: number;
  base_credits: number;
  credits: number;
  most_popular: boolean;
  best_value: boolean;
  sort_order: number;
  is_active: boolean;
}

export function AlgoTradeWalletPackageCard({ pkg, cta }: { pkg: AlgoTradeWalletPackage; cta: React.ReactNode }) {
  const perCredit = pkg.credits > 0 ? pkg.price_inr / pkg.credits : 0;

  return (
    <div
      className={`relative flex flex-col rounded-2xl border bg-card p-5 ${
        pkg.most_popular
          ? "border-amber-500/30 bg-amber-500/10 shadow-md"
          : "border-border"
      }`}
    >
      {pkg.most_popular && (
        <span className="absolute -top-3 left-5 rounded-md bg-amber-600 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white shadow">
          Most Popular!
        </span>
      )}
      {pkg.best_value && (
        <span className="absolute -top-3 right-5 rounded-md border border-amber-500/30 bg-card px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-amber-600 shadow">
          Best Value!
        </span>
      )}

      <h3 className="mt-2 text-base font-bold text-heading">{pkg.label}</h3>
      <p className="mt-1 text-2xl font-extrabold text-heading">
        ₹{pkg.price_inr.toLocaleString("en-IN")}
      </p>

      <div className="mt-4 border-t border-border pt-3">
        {pkg.base_credits !== pkg.credits && (
          <p className="text-sm text-muted line-through">{pkg.base_credits.toLocaleString("en-IN")}</p>
        )}
        <p className="text-xl font-bold text-heading">
          {pkg.credits.toLocaleString("en-IN")} <span className="text-sm font-medium text-muted">Credits</span>
        </p>
      </div>

      <div className="mt-4">{cta}</div>

      <p className="mt-3 text-xs text-muted">
        You pay ₹{perCredit.toFixed(2)} per credit
      </p>

      {!pkg.is_active && (
        <span className="mt-2 inline-block w-fit rounded-full bg-surface-alt px-2 py-0.5 text-[10px] font-semibold text-muted">
          Inactive
        </span>
      )}
    </div>
  );
}
