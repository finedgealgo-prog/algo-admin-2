import type React from "react";
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { useLocation } from "react-router";
import { useAuth } from "./AuthContext";
import { authFetch } from "../utils/authGuard";

const API_BASE = (import.meta.env.VITE_API_BASE_URL as string) || "http://localhost:8010/algo";
// algo.simulator is its own service (see simulator_main.py — port 8001), not
// nested under the /algo-prefixed algo.trade API_BASE above. Exported so the
// Admin > Subscription Plans screens hit the same base instead of a third
// redeclaration of this literal.
// Call sites in this file always append "/simulator/..." themselves, so this
// base must stay bare-origin — strip a trailing "/simulator" if the env var
// already carries it (VITE_SIMULATOR_API_BASE_URL does in .env.production).
export const SIMULATOR_API_BASE = (
  (import.meta.env.VITE_SIMULATOR_API_BASE_URL as string) || "http://localhost:8001"
).replace(/\/simulator\/?$/, "");

// algo-2_0 (port 8010) — same "/algo" prefix as API_BASE above, different
// service. Only used below on /fast-forward_2 (see onFastForward2Page) so
// that page's wallet/tier-balance calls never hit the old algo.trade
// backend (8000) at all, not even as a discarded duplicate.
const ALGO2_API_BASE = ((import.meta.env.VITE_ALGO2_API_BASE_URL as string) || "http://localhost:8010") + "/algo";

export type Feature = "simulator" | "trade" | "scanner" | "signal" | "live_trade" | "fast_forward" | "forward_test";
export type TokenType = Feature | "all";

// Product-scoped subscription plans — sim_subscription_plans rows (and the
// user's resolved my-plan) are now scoped per product. Omitting the
// `?product=` query param on the plans/my-plan endpoints defaults to
// "simulator" server-side (today's unchanged behavior).
export type Product = "simulator" | "crypto";

export interface Subscription {
  id: string;
  feature: TokenType;
  status: "active" | "expired" | "cancelled";
  expires_at: string | null;
  plan_id: string;
  plan_name: string;
  created_at?: string | null;
}

// ─── DB: algotrade_wallet ─────────────────────────────────────────────────────
// One universal, non-expiring credit balance per user (see "Add credits to
// your Wallet" popup) — spent on all 3 AlgoTrade tiers' page access and on
// deploy-limit purchases. Replaced the old per-tier expiring credit-batch
// model (algotrade_user_subscriptions) entirely.

// ─── DB: sim_subscription_plans ──────────────────────────────────────────────
// Master plan catalogue — 4 rows (free / oneday / standard / pro).
// Admin controls all values here; frontend just renders what API returns.
//
// API: GET /simulator/subscription/plans   (public — no auth needed)
//
// DB columns:
//   plan_id            "free" | "oneday" | "standard" | "pro"
//   plan_name          string
//   most_popular       boolean
//   is_active          boolean        (false = coming soon, hides Subscribe)
//   has_billing_toggle boolean        (show Monthly/Yearly toggle on card)
//   sort_order         number
//   price_oneday       number | null
//   price_monthly      number | null  (0 = free)
//   price_yearly       number | null
//   original_yearly    number | null  (strikethrough price)
//   per_day_monthly    number | null
//   per_day_yearly     number | null
//   active_strategy_limit  number     (-1 = unlimited)
//   advanced_slots     number
//   paper_trading      boolean
//   live_trading       boolean
//   live_mtm           boolean
//   stop_loss_target   boolean
//   upper_lower_adjustment boolean
//   telegram_email_alerts  boolean
//   buy_extra_slots    boolean
//   tradingview_integration boolean
//   priority_queue     boolean
//   execution_log_days number         (-1 = unlimited)
//   api_priority       "none" | "normal" | "high"
//   card_features      string[]       (bullet list shown on plan card)
//   card_inherit_label string | null  (e.g. "1 Day Plan +" shown before bullets)

// "enabled" = works normally, "disabled" = hidden, "locked" = visible but
// gated behind a plan-comparison prompt (see Trade Features below).
export type FeatureMode = "enabled" | "disabled" | "locked";

export interface SimPlanDef {
  // plan_id is the plan's real Mongo _id (as a string) — the only stable
  // reference into sim_subscription_plans. `slug` is an optional internal
  // tag ("free"/"oneday"/"standard"/"pro" for the built-in plans, usually
  // absent for admin-created ones) — only use it to identify the free plan
  // specifically; plan_id is otherwise opaque and shouldn't be compared
  // against string literals.
  plan_id: string;
  slug: string | null;
  plan_name: string;
  // Which product this plan belongs to. Optional because plans created
  // before this field existed won't carry it — treat a missing value as
  // "simulator" everywhere (see SubscriptionPlanEdit.tsx / SubscriptionPlans.tsx).
  product?: Product;
  most_popular: boolean;
  is_active: boolean;
  has_billing_toggle: boolean;
  sort_order: number;
  // Pricing
  price_oneday: number | null;
  price_monthly: number | null;
  price_yearly: number | null;
  original_yearly: number | null;
  per_day_monthly: number | null;
  per_day_yearly: number | null;
  // Limits
  active_strategy_limit: number;
  advanced_slots: number;
  // Feature flags
  paper_trading: boolean;
  live_trading: boolean;
  live_mtm: boolean;
  stop_loss_target: boolean;
  upper_lower_adjustment: boolean;
  telegram_email_alerts: boolean;
  buy_extra_slots: boolean;
  tradingview_integration: boolean;
  priority_queue: boolean;
  custom_strategies: boolean;
  reentry: boolean;
  premium_support: boolean;
  extra_slot_price: number | null;
  // Operational
  execution_log_days: number;
  api_priority: "none" | "normal" | "high";
  // Display content (stored in DB, editable by admin)
  card_features: string[];
  card_inherit_label: string | null;

  // ─── Subscription Plan Configuration (Admin > Subscription Plans) ───────────
  plan_description: string;
  billing_type: "monthly" | "yearly" | "lifetime" | "oneday";
  // Stop Loss & Target — stop_loss_target above is the parent toggle; these
  // four only apply once it's enabled (see Admin > Subscription Plans cascade).
  sl_target_individual_leg_sl: boolean;
  sl_target_individual_leg_target: boolean;
  sl_target_overall_sl: boolean;
  sl_target_overall_target: boolean;
  // Webhook — trade_generate_webhook_mode (on SimUserPlan/SimPlanDef) is the
  // sole on/off/locked control now; webhook_enabled used to duplicate it as a
  // separate boolean and was removed since the two always moved together.
  // Gates webhooks on an *existing* strategy only (per-side SL webhook,
  // "update strategy" webhook) — see create_strategy_webhook_mode below for
  // the separate "create a brand-new strategy via webhook" feature.
  webhook_url_limit: number; // -1 = unlimited
  // Distinct from trade_generate_webhook_mode/webhook_url_limit above: gates
  // only the "Generate Webhook URL" flow that creates a brand-new strategy
  // (blank/not-yet-saved builder) once the webhook fires. Never applies to
  // webhooks on an existing strategy. create_strategy_webhook_limit caps how
  // many currently-active strategies created this way a user can have at
  // once — strategies created any other way never count against it.
  create_strategy_webhook_mode: FeatureMode;
  create_strategy_webhook_limit: number; // -1 = unlimited
  // TradingView — tradingview_integration above is the parent toggle
  tv_bar_replay: boolean;
  tv_alerts_enabled: boolean;
  tv_price_alerts: boolean;
  tv_price_alerts_count: number; // -1 = unlimited
  tv_trendline_alerts: boolean;
  tv_trendline_alerts_count: number; // -1 = unlimited
  tv_indicator_alerts: boolean;
  tv_max_alerts_per_strategy: number; // -1 = unlimited
  tv_max_indicator_conditions: number;
  // Position Management
  manual_position_closing: boolean;
  auto_position_management: boolean;
  position_telegram_notifications: boolean;
  // Trade Features — 3-state per button: "enabled" (works normally),
  // "disabled" (hidden), "locked" (visible but shows a plan-comparison
  // prompt on click — wiring the click into the live Simulator pages is a
  // follow-up; this only stores the admin's chosen mode for now).
  trade_button_mode: FeatureMode;
  trade_generate_webhook_mode: FeatureMode;
  trade_add_alert_mode: FeatureMode;
  trade_payoff_graph_sl_mode: FeatureMode;
  // Upgrade Configuration
  upgrade_popup_enabled: boolean;
  credit_purchase_enabled: boolean;
  credit_purchase_amount: number | null;
}

// ─── DB: sim_user_subscriptions ──────────────────────────────────────────────
// One active row per user — resolved plan limits + user overrides merged.
//
// API: GET /simulator/subscription/my-plan   (requires auth)
//
// DB columns:
//   user_id                  ObjectId
//   plan_id                  string (ref: sim_subscription_plans)
//   advanced_slots_purchased number  (extra slots bought by user)
//   status                   "active" | "expired" | "free"
//   starts_at                datetime
//   expires_at               datetime | null
//   payment_id               string
//   razorpay_order_id        string
//
// Derived fields returned by API (joined from sim_subscription_plans):
//   advanced_slots_included  number
//   advanced_slots_total     included + purchased
//   [all feature flags]

export interface SimUserPlan {
  plan_id: string;
  plan_name: string;
  active_strategy_limit: number;
  advanced_slots_included: number;
  advanced_slots_purchased: number;
  advanced_slots_total: number;
  paper_trading: boolean;
  live_trading: boolean;
  live_mtm: boolean;
  stop_loss_target: boolean;
  upper_lower_adjustment: boolean;
  telegram_email_alerts: boolean;
  buy_extra_slots: boolean;
  tradingview_integration: boolean;
  priority_queue: boolean;
  execution_log_days: number;
  api_priority: "none" | "normal" | "high";
  status: "active" | "expired" | "free";
  expires_at: string | null;
  starts_at?: string | null;
  upgrade_popup_enabled: boolean;
  // Granular Subscription Plan Configuration fields — same semantics as
  // SimPlanDef's (parent/child cascades already enforced server-side,
  // -1 = unlimited sentinel on the numeric limits below).
  sl_target_individual_leg_sl: boolean;
  sl_target_individual_leg_target: boolean;
  sl_target_overall_sl: boolean;
  sl_target_overall_target: boolean;
  webhook_url_limit: number;
  create_strategy_webhook_mode: FeatureMode;
  create_strategy_webhook_limit: number;
  tv_bar_replay: boolean;
  tv_alerts_enabled: boolean;
  tv_price_alerts: boolean;
  tv_price_alerts_count: number;
  tv_trendline_alerts: boolean;
  tv_trendline_alerts_count: number;
  tv_indicator_alerts: boolean;
  tv_max_alerts_per_strategy: number;
  tv_max_indicator_conditions: number;
  manual_position_closing: boolean;
  auto_position_management: boolean;
  position_telegram_notifications: boolean;
  trade_button_mode: FeatureMode;
  trade_generate_webhook_mode: FeatureMode;
  trade_add_alert_mode: FeatureMode;
  trade_payoff_graph_sl_mode: FeatureMode;
}

// ─── Fallback plan definitions ───────────────────────────────────────────────
// Used when GET /simulator/subscription/plans API is not yet ready.
// Backend team should seed sim_subscription_plans collection with these values.
// Once API is live, these are ignored — real data takes over automatically.

const DEFAULT_PLANS: SimPlanDef[] = [
  {
    plan_id: "free",
    slug: "free",
    plan_name: "Free",
    most_popular: false,
    is_active: true,
    has_billing_toggle: false,
    sort_order: 1,
    price_oneday: null,
    price_monthly: 0,
    price_yearly: 0,
    original_yearly: null,
    per_day_monthly: null,
    per_day_yearly: null,
    active_strategy_limit: 2,
    advanced_slots: 0,
    paper_trading: true,
    live_trading: false,
    live_mtm: true,
    stop_loss_target: true,
    upper_lower_adjustment: true,
    telegram_email_alerts: true,
    buy_extra_slots: false,
    tradingview_integration: false,
    priority_queue: false,
    custom_strategies: false,
    reentry: true,
    premium_support: false,
    extra_slot_price: null,
    execution_log_days: 7,
    api_priority: "none",
    card_features: ["Paper Trading", "2 Default Strategies", "30s Execution Engine", "Live MTM", "Telegram / Email Alerts"],
    card_inherit_label: null,
    plan_description: "Get started with paper trading and up to 2 strategies, free forever.",
    billing_type: "monthly",
    sl_target_individual_leg_sl: true, sl_target_individual_leg_target: true,
    sl_target_overall_sl: false, sl_target_overall_target: false,
    webhook_url_limit: 0,
    create_strategy_webhook_mode: "locked", create_strategy_webhook_limit: 0,
    tv_bar_replay: false, tv_alerts_enabled: false, tv_price_alerts: false, tv_price_alerts_count: 0,
    tv_trendline_alerts: false, tv_trendline_alerts_count: 0,
    tv_indicator_alerts: false, tv_max_alerts_per_strategy: 0, tv_max_indicator_conditions: 0,
    manual_position_closing: true, auto_position_management: false,
    position_telegram_notifications: true,
    trade_button_mode: "enabled", trade_generate_webhook_mode: "locked",
    trade_add_alert_mode: "locked", trade_payoff_graph_sl_mode: "locked",
    upgrade_popup_enabled: true, credit_purchase_enabled: false, credit_purchase_amount: null,
  },
  {
    plan_id: "oneday",
    slug: "oneday",
    plan_name: "1 Day Plan",
    most_popular: false,
    is_active: true,
    has_billing_toggle: false,
    sort_order: 2,
    price_oneday: 149,
    price_monthly: null,
    price_yearly: null,
    original_yearly: null,
    per_day_monthly: null,
    per_day_yearly: null,
    active_strategy_limit: 50,
    advanced_slots: 0,
    paper_trading: true,
    live_trading: true,
    live_mtm: true,
    stop_loss_target: true,
    upper_lower_adjustment: true,
    telegram_email_alerts: true,
    buy_extra_slots: false,
    tradingview_integration: false,
    priority_queue: false,
    custom_strategies: true,
    reentry: true,
    premium_support: false,
    extra_slot_price: null,
    execution_log_days: 1,
    api_priority: "normal",
    card_features: ["Live Trading", "50 Active Strategies", "Stop Loss / Target", "Upper / Lower Adjustment", "Live MTM"],
    card_inherit_label: null,
    plan_description: "Full live trading access for a single day — try everything before you commit.",
    billing_type: "oneday",
    sl_target_individual_leg_sl: true, sl_target_individual_leg_target: true,
    sl_target_overall_sl: true, sl_target_overall_target: true,
    webhook_url_limit: 0,
    create_strategy_webhook_mode: "locked", create_strategy_webhook_limit: 0,
    tv_bar_replay: false, tv_alerts_enabled: false, tv_price_alerts: false, tv_price_alerts_count: 0,
    tv_trendline_alerts: false, tv_trendline_alerts_count: 0,
    tv_indicator_alerts: false, tv_max_alerts_per_strategy: 0, tv_max_indicator_conditions: 0,
    manual_position_closing: true, auto_position_management: true,
    position_telegram_notifications: true,
    trade_button_mode: "enabled", trade_generate_webhook_mode: "locked",
    trade_add_alert_mode: "locked", trade_payoff_graph_sl_mode: "locked",
    upgrade_popup_enabled: true, credit_purchase_enabled: false, credit_purchase_amount: null,
  },
  {
    plan_id: "standard",
    slug: "standard",
    plan_name: "Standard",
    most_popular: true,
    is_active: true,
    has_billing_toggle: true,
    sort_order: 3,
    price_oneday: null,
    price_monthly: 999,
    price_yearly: 7999,
    original_yearly: 11988,
    per_day_monthly: 33,
    per_day_yearly: 22,
    active_strategy_limit: 50,
    advanced_slots: 3,
    paper_trading: true,
    live_trading: true,
    live_mtm: true,
    stop_loss_target: true,
    upper_lower_adjustment: true,
    telegram_email_alerts: true,
    buy_extra_slots: true,
    tradingview_integration: true,
    priority_queue: false,
    custom_strategies: true,
    reentry: true,
    premium_support: false,
    extra_slot_price: 75,
    execution_log_days: 30,
    api_priority: "normal",
    card_features: ["3 Advanced Slots", "TradingView Integration", "Buy Extra Slots", "30 Day Execution Logs"],
    card_inherit_label: "1 Day Plan +",
    plan_description: "Unlimited regular strategies plus 3 Advanced slots, TradingView, and Webhooks.",
    billing_type: "monthly",
    sl_target_individual_leg_sl: true, sl_target_individual_leg_target: true,
    sl_target_overall_sl: true, sl_target_overall_target: true,
    webhook_url_limit: 1,
    create_strategy_webhook_mode: "enabled", create_strategy_webhook_limit: 1,
    tv_bar_replay: true, tv_alerts_enabled: true, tv_price_alerts: true, tv_price_alerts_count: 2,
    tv_trendline_alerts: true, tv_trendline_alerts_count: 2,
    tv_indicator_alerts: true, tv_max_alerts_per_strategy: 2, tv_max_indicator_conditions: 2,
    manual_position_closing: true, auto_position_management: true,
    position_telegram_notifications: true,
    trade_button_mode: "enabled", trade_generate_webhook_mode: "enabled",
    trade_add_alert_mode: "enabled", trade_payoff_graph_sl_mode: "enabled",
    upgrade_popup_enabled: true, credit_purchase_enabled: true, credit_purchase_amount: 75,
  },
  {
    plan_id: "pro",
    slug: "pro",
    plan_name: "Pro",
    most_popular: false,
    is_active: false,
    has_billing_toggle: true,
    sort_order: 4,
    price_oneday: null,
    price_monthly: 2499,
    price_yearly: 17999,
    original_yearly: 29988,
    per_day_monthly: 83,
    per_day_yearly: 49,
    active_strategy_limit: -1,
    advanced_slots: 20,
    paper_trading: true,
    live_trading: true,
    live_mtm: true,
    stop_loss_target: true,
    upper_lower_adjustment: true,
    telegram_email_alerts: true,
    buy_extra_slots: true,
    tradingview_integration: true,
    priority_queue: true,
    custom_strategies: true,
    reentry: true,
    premium_support: true,
    extra_slot_price: 75,
    execution_log_days: -1,
    api_priority: "high",
    card_features: ["20 Advanced Slots", "Priority Queue", "Unlimited Strategies", "Unlimited Logs", "High API Priority"],
    card_inherit_label: "Standard Plan +",
    plan_description: "Everything unlocked — unlimited strategies, 20 Advanced slots, unlimited Webhooks and alerts.",
    billing_type: "monthly",
    sl_target_individual_leg_sl: true, sl_target_individual_leg_target: true,
    sl_target_overall_sl: true, sl_target_overall_target: true,
    webhook_url_limit: -1,
    create_strategy_webhook_mode: "enabled", create_strategy_webhook_limit: -1,
    tv_bar_replay: true, tv_alerts_enabled: true, tv_price_alerts: true, tv_price_alerts_count: -1,
    tv_trendline_alerts: true, tv_trendline_alerts_count: -1,
    tv_indicator_alerts: true, tv_max_alerts_per_strategy: -1, tv_max_indicator_conditions: 10,
    manual_position_closing: true, auto_position_management: true,
    position_telegram_notifications: true,
    trade_button_mode: "enabled", trade_generate_webhook_mode: "enabled",
    trade_add_alert_mode: "enabled", trade_payoff_graph_sl_mode: "enabled",
    upgrade_popup_enabled: false, credit_purchase_enabled: false, credit_purchase_amount: null,
  },
];

// ─── Crypto fallback plan definitions ────────────────────────────────────────
// Used when GET /simulator/subscription/plans?product=crypto isn't reachable
// yet (or before the backend's product-scoping lands) — just a single "free"
// tier so /plan/crypto never crashes on an empty list before the fetch
// resolves. Advanced/webhook features stay locked/disabled, matching the
// simulator free tier's posture.
const DEFAULT_CRYPTO_PLANS: SimPlanDef[] = [
  {
    plan_id: "crypto-free",
    slug: "free",
    plan_name: "Free",
    product: "crypto",
    most_popular: false,
    is_active: true,
    has_billing_toggle: false,
    sort_order: 1,
    price_oneday: null,
    price_monthly: 0,
    price_yearly: 0,
    original_yearly: null,
    per_day_monthly: null,
    per_day_yearly: null,
    active_strategy_limit: 2,
    advanced_slots: 0,
    paper_trading: true,
    live_trading: false,
    live_mtm: true,
    stop_loss_target: true,
    upper_lower_adjustment: true,
    telegram_email_alerts: true,
    buy_extra_slots: false,
    tradingview_integration: false,
    priority_queue: false,
    custom_strategies: false,
    reentry: true,
    premium_support: false,
    extra_slot_price: null,
    execution_log_days: 7,
    api_priority: "none",
    card_features: ["Paper Trading", "2 Default Strategies", "30s Execution Engine", "Live MTM", "Telegram / Email Alerts"],
    card_inherit_label: null,
    plan_description: "Get started trading BTC/ETH options in paper mode, free forever.",
    billing_type: "monthly",
    sl_target_individual_leg_sl: true, sl_target_individual_leg_target: true,
    sl_target_overall_sl: false, sl_target_overall_target: false,
    webhook_url_limit: 0,
    create_strategy_webhook_mode: "locked", create_strategy_webhook_limit: 0,
    tv_bar_replay: false, tv_alerts_enabled: false, tv_price_alerts: false, tv_price_alerts_count: 0,
    tv_trendline_alerts: false, tv_trendline_alerts_count: 0,
    tv_indicator_alerts: false, tv_max_alerts_per_strategy: 0, tv_max_indicator_conditions: 0,
    manual_position_closing: true, auto_position_management: false,
    position_telegram_notifications: true,
    trade_button_mode: "enabled", trade_generate_webhook_mode: "locked",
    trade_add_alert_mode: "locked", trade_payoff_graph_sl_mode: "locked",
    upgrade_popup_enabled: true, credit_purchase_enabled: false, credit_purchase_amount: null,
  },
];

// ─── Default free user plan ───────────────────────────────────────────────────
// Used until API responds
const FREE_PLAN: SimUserPlan = {
  plan_id: "free",
  plan_name: "Free",
  active_strategy_limit: 2,
  advanced_slots_included: 0,
  advanced_slots_purchased: 0,
  advanced_slots_total: 0,
  paper_trading: true,
  live_trading: false,
  live_mtm: true,
  stop_loss_target: true,
  upper_lower_adjustment: true,
  telegram_email_alerts: true,
  buy_extra_slots: false,
  tradingview_integration: false,
  priority_queue: false,
  execution_log_days: 7,
  api_priority: "none",
  status: "free",
  expires_at: null,
  starts_at: null,
  upgrade_popup_enabled: true,
  sl_target_individual_leg_sl: true,
  sl_target_individual_leg_target: true,
  sl_target_overall_sl: false,
  sl_target_overall_target: false,
  webhook_url_limit: 0,
  create_strategy_webhook_mode: "locked",
  create_strategy_webhook_limit: 0,
  tv_bar_replay: false,
  tv_alerts_enabled: false,
  tv_price_alerts: false,
  tv_price_alerts_count: 0,
  tv_trendline_alerts: false,
  tv_trendline_alerts_count: 0,
  tv_indicator_alerts: false,
  tv_max_alerts_per_strategy: 0,
  tv_max_indicator_conditions: 0,
  manual_position_closing: true,
  auto_position_management: false,
  position_telegram_notifications: true,
  trade_button_mode: "enabled",
  trade_generate_webhook_mode: "locked",
  trade_add_alert_mode: "locked",
  trade_payoff_graph_sl_mode: "locked",
};

// ─── Default free crypto user plan ───────────────────────────────────────────
// Used until the crypto my-plan API responds — same shape/posture as FREE_PLAN.
const CRYPTO_FREE_PLAN: SimUserPlan = {
  ...FREE_PLAN,
  plan_id: "crypto-free",
  plan_name: "Free",
};

// ─── Context ──────────────────────────────────────────────────────────────────

type SubscriptionContextType = {
  subscriptions: Subscription[];
  algoWalletBalance: number;
  // Per-tier strategy-slot balance — bought by spending wallet credits via
  // buy-limit, each purchase its own 30-day expiring batch. 0 means this
  // tier has never been bought (or every batch has expired), independent of
  // how much money is still sitting in the universal wallet.
  algoTierBalances: Record<string, number>;
  simPlan: SimUserPlan;
  simPlans: SimPlanDef[];
  // Product-scoped ("?product=crypto") counterparts of simPlan/simPlans above —
  // same shape, fetched in parallel, exposed separately so crypto pages never
  // have to guess which product a plan belongs to.
  cryptoPlan: SimUserPlan;
  cryptoPlans: SimPlanDef[];
  isLoading: boolean;
  hasLoadedOnce: boolean;
  plansLoading: boolean;
  cryptoPlansLoading: boolean;
  hasAccess: (feature: Feature) => boolean;
  refresh: () => void;
};

const FULL_ACCESS_USER_IDS = new Set(["6a3917c7e0e323bfd2a398e7"]);

const SubscriptionContext = createContext<SubscriptionContextType | undefined>(undefined);

export const SubscriptionProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { token, user } = useAuth();
  const location = useLocation();
  // Only whether we're inside /simulator/* matters to fetchUserData below (which
  // backend to call) — using the raw pathname as its dependency instead re-ran
  // all 4 subscription/wallet/tier fetches on every single in-app navigation
  // (this provider wraps the whole layout, so that meant every route change,
  // app-wide). Actions that actually change this data (buying credits, etc.)
  // already call the exposed refresh() explicitly — see AlgoTradeBuyLimitModal.
  const onSimulatorPage = location.pathname.startsWith("/simulator");
  // Same reasoning as onSimulatorPage above, for algo-2_0's page — wallet/tier
  // calls from here must go to algo-2_0 (8010), never the old backend (8000).
  const onFastForward2Page = location.pathname.startsWith("/fast-forward_2");
  const [subscriptions, setSubscriptions] = useState<Subscription[]>([]);
  const [algoWalletBalance, setAlgoWalletBalance] = useState(0);
  const [algoTierBalances, setAlgoTierBalances] = useState<Record<string, number>>({});
  const [simPlan, setSimPlan] = useState<SimUserPlan>(FREE_PLAN);
  const [simPlans, setSimPlans] = useState<SimPlanDef[]>([]);
  const [cryptoPlan, setCryptoPlan] = useState<SimUserPlan>(CRYPTO_FREE_PLAN);
  const [cryptoPlans, setCryptoPlans] = useState<SimPlanDef[]>([]);
  // Starts true (not false) so FeatureGate blocks children on the very first render
  // already — starting false let FeatureGate mount the routed page immediately (with
  // fallback data), then the fetchUserData mount effect flipped this to true a moment
  // later (unmounting that same page), then back to false once the fetch resolved
  // (remounting it again fresh). That extra real mount/unmount/remount cycle re-ran
  // every one of the page's own mount-effect API calls a second time, ~1-2s apart
  // (the fetch's own round-trip time) — not a StrictMode artifact, a genuine double
  // fetch, reproduced via a fetch-tracer: every duplicate was exactly the fetchUserData
  // round-trip time apart, never near-instant like StrictMode's double-invoke would be.
  const [isLoading, setIsLoading] = useState(true);
  // Set once, after the very first fetchUserData completes (success or fail), and
  // never reset — see FeatureGate.tsx's use of it alongside isLoading. Without it,
  // FeatureGate returned null (unmounting its children) on *every* isLoading flip,
  // including background refreshes from a later token/onSimulatorPage change — that
  // unmounted then remounted the whole routed page, re-running every one of its own
  // mount effects a second time (explains both the white-screen flash and the
  // "APIs called twice" reports, on top of StrictMode's separate dev-only double-fire).
  const [hasLoadedOnce, setHasLoadedOnce] = useState(false);
  const [plansLoading, setPlansLoading] = useState(true);
  const [cryptoPlansLoading, setCryptoPlansLoading] = useState(true);

  // Fetch all plan definitions (public — no auth required), both products in
  // parallel. Falls back to DEFAULT_PLANS / DEFAULT_CRYPTO_PLANS when the API
  // is not yet ready.
  const fetchPlanDefs = useCallback(async () => {
    setPlansLoading(true);
    setCryptoPlansLoading(true);
    try {
      const [simRes, cryptoRes] = await Promise.allSettled([
        fetch(`${SIMULATOR_API_BASE}/simulator/subscription/plans`),
        fetch(`${SIMULATOR_API_BASE}/simulator/subscription/plans?product=crypto`),
      ]);

      if (simRes.status === "fulfilled" && simRes.value.ok) {
        const data = (await simRes.value.json()) as SimPlanDef[];
        const sorted = data.sort((a, b) => a.sort_order - b.sort_order);
        setSimPlans(sorted.length > 0 ? sorted : DEFAULT_PLANS);
      } else {
        // API not ready — use seeded defaults so UI always shows plans
        setSimPlans(DEFAULT_PLANS);
      }

      if (cryptoRes.status === "fulfilled" && cryptoRes.value.ok) {
        const data = (await cryptoRes.value.json()) as SimPlanDef[];
        const sorted = data.sort((a, b) => a.sort_order - b.sort_order);
        setCryptoPlans(sorted.length > 0 ? sorted : DEFAULT_CRYPTO_PLANS);
      } else {
        setCryptoPlans(DEFAULT_CRYPTO_PLANS);
      }
    } catch {
      // API not ready — use seeded defaults so UI always shows plans
      setSimPlans(DEFAULT_PLANS);
      setCryptoPlans(DEFAULT_CRYPTO_PLANS);
    } finally {
      setPlansLoading(false);
      setCryptoPlansLoading(false);
    }
  }, []);

  // Fetch user subscriptions + user's current sim plan (auth required)
  const fetchUserData = useCallback(async () => {
    if (!token) {
      setSubscriptions([]);
      setSimPlan(FREE_PLAN);
      setCryptoPlan(CRYPTO_FREE_PLAN);
      setAlgoWalletBalance(0);
      setAlgoTierBalances({});
      setIsLoading(false);
      setHasLoadedOnce(true);
      return;
    }
    setIsLoading(true);
    try {
      // Same /auth/subscriptions handler is mounted on both services (see
      // algo.simulator/api.py's payment_router include) — call algo.trade's
      // (8000, /algo) everywhere except while inside /simulator/* pages, where
      // it should hit algo.simulator's own (8001, /simulator) instead so this
      // page never depends on algo.trade being up.
      const subscriptionsUrl = onSimulatorPage
        ? `${SIMULATOR_API_BASE}/simulator/auth/subscriptions`
        : `${API_BASE}/auth/subscriptions`;
      // Wallet balance / per-tier balances are AlgoTrade-only concepts (Live Trade/
      // Fast-Forward/Forward Test credit gating) — never relevant on a /simulator/*
      // page, so skip both calls there entirely instead of firing and discarding them.
      // On /fast-forward_2 they ARE relevant (AlgoTradeStatsBar2 reads this same
      // context data) but must come from algo-2_0 (8010), not the old backend —
      // that page must never call port 8000 for these two, not even as a fire-
      // and-discard duplicate alongside its own direct 8010 calls.
      const walletTierBase = onFastForward2Page ? ALGO2_API_BASE : API_BASE;
      const [subRes, simRes, cryptoRes, walletRes, tierRes] = await Promise.allSettled([
        authFetch(subscriptionsUrl),
        authFetch(`${SIMULATOR_API_BASE}/simulator/subscription/my-plan`),
        authFetch(`${SIMULATOR_API_BASE}/simulator/subscription/my-plan?product=crypto`),
        onSimulatorPage
          ? Promise.resolve(null)
          : authFetch(`${walletTierBase}/algotrade/wallet/balance`),
        onSimulatorPage
          ? Promise.resolve(null)
          : authFetch(`${walletTierBase}/algotrade/subscription/my-tier-balances`),
      ]);

      if (subRes.status === "fulfilled" && subRes.value?.ok) {
        setSubscriptions((await subRes.value.json()) as Subscription[]);
      }

      if (simRes.status === "fulfilled" && simRes.value?.ok) {
        setSimPlan((await simRes.value.json()) as SimUserPlan);
      } else {
        setSimPlan(FREE_PLAN);
      }

      if (cryptoRes.status === "fulfilled" && cryptoRes.value?.ok) {
        setCryptoPlan((await cryptoRes.value.json()) as SimUserPlan);
      } else {
        setCryptoPlan(CRYPTO_FREE_PLAN);
      }

      if (walletRes.status === "fulfilled" && walletRes.value?.ok) {
        setAlgoWalletBalance(((await walletRes.value.json()) as { balance: number }).balance);
      } else {
        setAlgoWalletBalance(0);
      }

      if (tierRes.status === "fulfilled" && tierRes.value?.ok) {
        setAlgoTierBalances((await tierRes.value.json()) as Record<string, number>);
      } else {
        setAlgoTierBalances({});
      }
    } catch {
      // silently fail
    } finally {
      setIsLoading(false);
      setHasLoadedOnce(true);
    }
  }, [token, onSimulatorPage, onFastForward2Page]);

  // Guards below stop StrictMode's dev-only double-effect-invoke from firing each
  // of these as a genuine second network call (unlike fno-stocks/mcx-commodities
  // elsewhere in the app, these had no such guard). Keyed so a *real* dependency
  // change (token/onSimulatorPage/onFastForward2Page) still refetches — only an
  // immediate repeat with the same key is skipped. refresh() below calls the
  // fetchers directly, bypassing these refs entirely, so an explicit refresh
  // always goes through.
  const plansMountFetchedRef = useRef(false);
  useEffect(() => {
    if (plansMountFetchedRef.current) return;
    plansMountFetchedRef.current = true;
    void fetchPlanDefs();
  }, [fetchPlanDefs]);

  const userDataFetchKeyRef = useRef<string | null>(null);
  useEffect(() => {
    const key = `${token ?? ""}|${onSimulatorPage}|${onFastForward2Page}`;
    if (userDataFetchKeyRef.current === key) return;
    userDataFetchKeyRef.current = key;
    void fetchUserData();
  }, [fetchUserData, token, onSimulatorPage, onFastForward2Page]);

  const hasAccess = useCallback(
    (feature: Feature) => {
      if (user && FULL_ACCESS_USER_IDS.has(user.id)) return true;
      if (feature === "simulator") {
        // Every sim plan (including Free) grants paper_trading — this gate is
        // only the page-level "can they even open the Simulator" check.
        // Plan-specific limits (active strategies, live trading, advanced
        // slots) are enforced deeper inside each page, not here.
        return (
          simPlan.paper_trading ||
          subscriptions.some(
            (s) => s.status === "active" && (s.feature === "simulator" || s.feature === "all")
          )
        );
      }
      if (feature === "live_trade" || feature === "fast_forward" || feature === "forward_test") {
        // AlgoTrade page access is just "does this user hold any wallet
        // balance" — the wallet is universal, not scoped per tier.
        return algoWalletBalance > 0;
      }
      return subscriptions.some(
        (s) => s.status === "active" && (s.feature === feature || s.feature === "all")
      );
    },
    [subscriptions, algoWalletBalance, simPlan, user]
  );

  return (
    <SubscriptionContext.Provider
      value={{
        subscriptions,
        algoWalletBalance,
        algoTierBalances,
        simPlan,
        simPlans,
        cryptoPlan,
        cryptoPlans,
        isLoading,
        hasLoadedOnce,
        plansLoading,
        cryptoPlansLoading,
        hasAccess,
        refresh: () => {
          void fetchPlanDefs();
          void fetchUserData();
        },
      }}
    >
      {children}
    </SubscriptionContext.Provider>
  );
};

export const useSubscription = () => {
  const ctx = useContext(SubscriptionContext);
  if (!ctx) throw new Error("useSubscription must be used within SubscriptionProvider");
  return ctx;
};
