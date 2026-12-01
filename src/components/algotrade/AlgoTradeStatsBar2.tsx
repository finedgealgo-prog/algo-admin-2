import { useEffect, useState } from "react";
import { BadgeIndianRupee, Layers3 } from "lucide-react";
import { getAuthToken } from "../../utils/authGuard";

// Forked from AlgoTradeStatsBar.tsx — same UI, but reads algo-2_0's own
// /algo/algotrade/wallet/balance + /algo/algotrade/subscription/my-tier-balances
// (path-compatible clones of the old routes, see api/routers/algotrade_stats.py)
// instead of the app-wide SubscriptionContext (which calls the old algo.trade
// backend, port 8000). algo-2_0 is virtual-only — there's no real credit/plan
// limit to enforce, so both always report "unlimited". No buy-limit/wallet
// modals — balance is never 0, so those actions never trigger.

const ALGO2_BASE = ((import.meta.env.VITE_ALGO2_API_BASE_URL as string) || "http://localhost:8010") + "/algo";

export function AlgoTradeStatsBar2({
  tier,
  showHistory = true,
  className = "",
}: {
  tier: "live_trade" | "fast_forward" | "forward_test";
  showHistory?: boolean;
  className?: string;
}) {
  const [walletBalance, setWalletBalance] = useState(0);
  const [tierBalances, setTierBalances] = useState<Record<string, number>>({});

  useEffect(() => {
    const token = getAuthToken();
    const authHeaders = token ? { headers: { Authorization: `Bearer ${token}` } } : undefined;
    fetch(`${ALGO2_BASE}/algotrade/wallet/balance`, authHeaders)
      .then(r => r.ok ? r.json() : null)
      .then((data: { balance?: number } | null) => setWalletBalance(data?.balance ?? 0))
      .catch(() => {});
    fetch(`${ALGO2_BASE}/algotrade/subscription/my-tier-balances`, authHeaders)
      .then(r => r.ok ? r.json() : null)
      .then((data: Record<string, number> | null) => setTierBalances(data ?? {}))
      .catch(() => {});
  }, []);

  const tierBalance = tierBalances[tier] ?? 0;
  const available = tierBalances[`balance_${tier}`] ?? tierBalance;
  const deployedCount = Math.max(0, tierBalance - available);

  return (
    <div className={`ml-auto flex items-center gap-0 ${className}`.trim()}>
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
        <span className="text-sm font-semibold text-heading">{walletBalance.toLocaleString()}</span>
      </div>
      <div className="mx-2 h-5 w-px shrink-0 bg-surface-alt" />
      <div className="flex items-center gap-1 whitespace-nowrap px-0 py-0">
        <span className="inline-flex h-5 w-5 items-center justify-center text-body" title="Strategies Deployed" aria-label="Strategies Deployed">
          <Layers3 className="h-3.5 w-3.5" />
        </span>
        <span className="text-sm font-semibold text-heading">{deployedCount}/{tierBalance.toLocaleString()}</span>
      </div>
    </div>
  );
}
