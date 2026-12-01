import { useState } from "react";
import { BadgeIndianRupee, Layers3 } from "lucide-react";
import { useSubscription } from "../../context/SubscriptionContext";
import { AlgoTradeBuyLimitModal } from "./AlgoTradeBuyLimitModal";
import { AlgoTradeWalletModal } from "./AlgoTradeWalletModal";

export function AlgoTradeStatsBar({
  tier,
  showHistory = true,
  className = "",
}: {
  tier: "live_trade" | "fast_forward" | "forward_test";
  showHistory?: boolean;
  className?: string;
}) {
  const { algoWalletBalance, algoTierBalances } = useSubscription();
  const [buyLimitOpen, setBuyLimitOpen] = useState(false);
  const [walletOpen, setWalletOpen] = useState(false);

  const tierBalance = algoTierBalances[tier] ?? 0;
  // my-tier-balances also returns balance_<tier>: how many of this tier's slots are
  // still free right now (total minus currently-running, see payment.py's
  // _algotrade_currently_running) — deployedCount is just the other half of that same
  // number, so every stats bar stays in sync with a single fetch instead of each page
  // making its own separate deploy-status round-trip.
  const available = algoTierBalances[`balance_${tier}`] ?? tierBalance;
  const deployedCount = Math.max(0, tierBalance - available);

  return (
    <div className={`ml-auto flex items-center gap-0 ${className}`.trim()}>
      {/* Placeholder — not wired to a destination yet, no page-level
          (cross-strategy) history view exists to link to. */}
      {showHistory && (
        <button
          type="button"
          className="h-[34px] px-3 rounded-[10px] border border-primary/25 bg-card text-heading text-[13px] font-semibold hover:bg-surface-alt/60 transition-colors"
        >
          History
        </button>
      )}
      <div className="flex items-center gap-1 whitespace-nowrap px-0 py-0">
        <span className="inline-flex h-5 w-5 items-center justify-center text-body" title="Credits Available" aria-label="Credits Available">
          <BadgeIndianRupee className="h-3.5 w-3.5" />
        </span>
        <span className="text-sm font-semibold text-heading">{algoWalletBalance}</span>
        {algoWalletBalance === 0 ? (
          <button
            type="button"
            onClick={() => setWalletOpen(true)}
            className="text-[10px] font-semibold text-primary hover:underline"
          >
            Add Plan
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setWalletOpen(true)}
            className="text-[10px] font-semibold text-primary hover:underline"
          >
            Add
          </button>
        )}
      </div>
      <div className="mx-2 h-5 w-px shrink-0 bg-surface-alt" />
      <div className="flex items-center gap-1 whitespace-nowrap px-0 py-0">
        <span className="inline-flex h-5 w-5 items-center justify-center text-body" title="Strategies Deployed" aria-label="Strategies Deployed">
          <Layers3 className="h-3.5 w-3.5" />
        </span>
        {tierBalance === 0 ? (
          <button
            type="button"
            onClick={() => setBuyLimitOpen(true)}
            className="text-[10px] font-semibold text-primary hover:underline"
          >
            Add Plan
          </button>
        ) : (
          <>
            <span className="text-sm font-semibold text-heading">{deployedCount}/{tierBalance}</span>
            <button
              type="button"
              onClick={() => setBuyLimitOpen(true)}
              className="text-[10px] font-semibold text-primary hover:underline"
            >
              Upgrade
            </button>
          </>
        )}
      </div>

      <AlgoTradeBuyLimitModal isOpen={buyLimitOpen} onClose={() => setBuyLimitOpen(false)} onOpenWallet={() => setWalletOpen(true)} />
      <AlgoTradeWalletModal isOpen={walletOpen} onClose={() => setWalletOpen(false)} />
    </div>
  );
}
