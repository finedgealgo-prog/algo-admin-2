import {
  Activity,
  BarChart3,
  Briefcase,
  Bitcoin,
  Database,
  LayoutDashboard,
  Layers,
  LineChart,
  PlugZap,
  ScanSearch,
  Search,
  Send,
  Sparkles,
  Tag,
  UserCheck,
  Users,
  Wallet,
  Zap,
} from "lucide-react";

// Same menu as algo-admin's layout/TopMenu.tsx (finedgealgo.com). Kept in its own
// file so App.tsx can register a route for every entry.

export type SubItem = {
  label: string;
  href: string;
};

export type NavItem = {
  id: string;
  label: string;
  icon: React.ElementType;
  href?: string;
  children?: SubItem[];
};

export const NAV_ITEMS: NavItem[] = [
  {
    id: "dashboard",
    label: "Dashboard",
    icon: LayoutDashboard,
    children: [
      { label: "Ecommerce", href: "/dashboard" },
      { label: "Stocks", href: "/stocks" },
    ],
  },
  {
    id: "simulator",
    label: "Simulator",
    icon: LineChart,
    children: [
      { label: "Simulator", href: "/simulator/simulator" },
      { label: "Builder", href: "/simulator/paper-trade-new" },
      { label: "Portfolio", href: "/simulator/portfolio-new" },
      { label: "Webhook Strategies", href: "/simulator/paper-trade" },
      { label: "Live Positions", href: "/simulator/positions" },
      { label: "Open Interest", href: "/simulator/open-interest" },
      { label: "Hall of Fame", href: "/simulator/hall-of-fame" },
    ],
  },
  {
    id: "crypto",
    label: "Crypto",
    icon: Bitcoin,
    children: [
      { label: "Algo", href: "/crypto/algo/strategy" },
      { label: "Simulator", href: "/simulator/crypto" },
      { label: "Builder", href: "/simulator/crypto" },
      { label: "Backtest", href: "/simulator/crypto-backtest-new" },
      { label: "Portfolio", href: "/simulator/crypto-portfolio-new" },
      { label: "Webhook Strategies", href: "/simulator/crypto" },
      { label: "Live Positions", href: "/simulator/crypto-live-positions" },
      { label: "Open Interest", href: "/simulator/crypto-open-interest" },
      { label: "Straddle Chart", href: "/simulator/crypto-straddle-chart" },
      { label: "PnL Analysis", href: "/crypto/pnl-analysis" },
      { label: "Strategy Backtest", href: "/crypto/strategy-backtest" },
      { label: "Strategy", href: "/crypto/strategy" },
      { label: "AlgoTest Accounts", href: "/crypto/algotest-accounts" },
    ],
  },
  {
    id: "algo-trade",
    label: "Algo Trade",
    icon: Activity,
    children: [
      { label: "Live Trade", href: "/live-trade" },
      { label: "Fast Forward", href: "/fast-forward" },
      { label: "Fast Forward 2.0", href: "/fast-forward_2" },
      { label: "Algo Trade 2.0", href: "/algo-trade_2" },
      { label: "AlgoTest Positions", href: "/algotest-positions" },
      { label: "Forward Test", href: "/forward-test" },
      { label: "Strategy", href: "/algo/strategy" },
      { label: "Portfolio", href: "/algo/portfolios" },
      { label: "My Brokers", href: "/broker-setup" },
    ],
  },
  {
    id: "broker-setup",
    label: "Broker Setup",
    icon: PlugZap,
    href: "/broker-setup",
  },
  {
    id: "scanner",
    label: "finEdge Scanner",
    icon: ScanSearch,
    children: [
      { label: "EOD Score", href: "/scanner/eod-score" },
      { label: "Bees Ratio", href: "/scanner/bees-ratio" },
      { label: "Portfolio", href: "/scanner/portfolio" },
      { label: "Backtest", href: "/scanner/backtest" },
      { label: "Multi Strategy", href: "/scanner/multi-strategy" },
      { label: "Combained Backtest", href: "/scanner/combained-backtest" },
    ],
  },
  {
    id: "signal",
    label: "Signal",
    icon: Activity,
    children: [
      { label: "Full Chart", href: "/simulator/full-chart" },
      { label: "Signal Chart", href: "/simulator/signal-chart" },
      { label: "quantman", href: "/signal/quantman" },
      { label: "Strategy", href: "/signal/strategy" },
      { label: "Neostock", href: "/signal/neostock" },
      { label: "F&O Historical", href: "/signal/fno-historical" },
    ],
  },
  {
    id: "analyse",
    label: "Analyse",
    icon: Search,
    children: [
      { label: "Option Chain", href: "/option-chain" },
      { label: "Terminal", href: "/analyse/terminal" },
      { label: "Chart", href: "/analyse" },
      { label: "Strangle Daily", href: "/analyse/strangle-daily" },
    ],
  },
  {
    id: "plans-credits",
    label: "Plans & Credits",
    icon: Layers,
    children: [
      { label: "Simulator", href: "/plan/simulator" },
      { label: "Crypto", href: "/plan/crypto" },
      { label: "Simulator TV", href: "/plan/simulator-tv" },
      { label: "AlgoTrade Plan", href: "/plan/algo-trade" },
    ],
  },
];

// Shown instead of NAV_ITEMS when the logged-in user is an admin (user?.is_admin).
export const ADMIN_NAV_ITEMS: NavItem[] = [
  { id: "admin-dashboard", label: "Dashboard", icon: LayoutDashboard, href: "/admin/dashboard" },
  {
    id: "admin-users",
    label: "User Details",
    icon: Users,
    children: [
      { label: "User List", href: "/admin/users" },
      { label: "Create User", href: "/admin/create-user" },
    ],
  },
  { id: "admin-telegram", label: "Send Telegram Message", icon: Send, href: "/admin/telegram-message" },
  { id: "admin-prewarm", label: "Chain Prewarm Config", icon: Database, href: "/admin/prewarm-config" },
  { id: "admin-subscription-plans", label: "Subscription Plans", icon: Layers, href: "/admin/subscription-plans" },
  { id: "admin-active-subscriptions", label: "Active Subscriptions", icon: UserCheck, href: "/admin/subscriptions" },
  { id: "admin-feature-plans", label: "Feature Plans", icon: Sparkles, href: "/admin/feature-plans" },
  { id: "admin-pricing-plans", label: "Pricing Plans", icon: Tag, href: "/admin/pricing-plans" },
  { id: "admin-monitors", label: "Monitors", icon: Activity, href: "/admin/monitors" },
  { id: "admin-virtual-trade", label: "Virtual Trade", icon: Zap, href: "/admin/virtual-trade" },
];

// Investor logins (role "investor") see only these pages. Crypto → Strategy Backtest is
// safe for them: the API sends investors anonymised strategies ("Strategy 1", "Strategy 2" …,
// no real names / AlgoTest ids / portfolio name — routers/crypto_backtest.py).
export const INVESTOR_NAV_ITEMS: NavItem[] = [
  { id: "pnl-analysis", label: "PnL Analysis", icon: BarChart3, href: "/crypto/pnl-analysis" },
  { id: "positions", label: "Positions", icon: Briefcase, href: "/algotest-positions" },
  { id: "my-investment", label: "My Investment", icon: Wallet, href: "/my-investment" },
  {
    id: "crypto",
    label: "Crypto",
    icon: Bitcoin,
    children: [{ label: "Strategy Backtest", href: "/crypto/strategy-backtest" }],
  },
];
export const INVESTOR_PATHS = INVESTOR_NAV_ITEMS.flatMap((i) => (i.children ? i.children.map((c) => c.href) : [i.href!]));

// Extra menu for a sub-admin (role "subadmin"): manage investor logins.
export const INVESTORS_NAV_ITEM: NavItem = {
  id: "investors",
  label: "Investors",
  icon: Users,
  children: [
    { label: "Investors", href: "/investors" },
    { label: "Investor History", href: "/investors/history" },
    { label: "API Accounts", href: "/investors/accounts" },
    { label: "AlgoTest Accounts", href: "/crypto/algotest-accounts" },
  ],
};

// A sub-admin's main menu: NAV_ITEMS plus Crypto → Backtest Upload (daily AlgoTest upload;
// the API refuses it for anyone else — routers/crypto_backtest.py).
export const SUBADMIN_NAV_ITEMS: NavItem[] = NAV_ITEMS.map((item) =>
  item.id === "crypto"
    ? { ...item, children: [...(item.children ?? []), { label: "Backtest Upload", href: "/crypto/backtest-upload" }] }
    : item,
);

// Exact match, or a prefix match for routes that carry dynamic segments.
export function isHrefActive(pathname: string, href: string): boolean {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function isItemActive(pathname: string, item: NavItem): boolean {
  if (item.href) return isHrefActive(pathname, item.href);
  return item.children?.some((sub) => isHrefActive(pathname, sub.href)) ?? false;
}

/** Every distinct path the menus link to. */
export const APP_PATHS = [
  ...new Set(
    [...NAV_ITEMS, ...ADMIN_NAV_ITEMS]
      .flatMap((item) => (item.children ? item.children.map((c) => c.href) : [item.href ?? ""]))
      .filter(Boolean),
  ),
];

/** Menu section + item label for a path, e.g. "/crypto/pnl-analysis" → ["Crypto", "PnL Analysis"]. */
export function findNavLabel(pathname: string): [string, string] | null {
  for (const item of [...NAV_ITEMS, ...ADMIN_NAV_ITEMS]) {
    if (item.href && pathname === item.href) return [item.label, item.label];
    const sub = item.children?.find((c) => c.href === pathname);
    if (sub) return [item.label, sub.label];
  }
  return null;
}
