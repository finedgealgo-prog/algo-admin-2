import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { authFetch } from "../../utils/authGuard";
import { useNavigate } from "react-router";
import { Briefcase, Layers, LineChart, RefreshCw, TrendingDown, TrendingUp, Wallet } from "lucide-react";
import PageBreadcrumb from "../../components/common/PageBreadCrumb";
import PageMeta from "../../components/common/PageMeta";
import StatusToast, { type ToastMessage } from "../../components/common/StatusToast";
import PortfolioTrendPopup from "../../components/scanner/PortfolioTrendPopup";
import PortfolioTreeNav from "../../components/scanner/PortfolioTreeNav";

const SIGMA_API_BASE = ((import.meta.env.VITE_SCANNER_API_BASE_URL as string) || (import.meta.env.VITE_SIGMA_API_BASE_URL as string) || "http://localhost:8000/scanner");
const REFRESH_OPTIONS = [
  { value: 3, label: "3 Sec" },
  { value: 5, label: "5 Sec" },
  { value: 10, label: "10 Sec" },
  { value: 20, label: "20 Sec" },
  { value: 30, label: "30 Sec" },
  { value: 60, label: "60 Sec" },
];

type PortfolioSummary = {
  portfolio_id?: string;
  portfolio_name?: string;
  strategy_name?: string;
  portfolio_master_id?: string;
  portfolio_master_name?: string;
  description?: string;
  is_live?: boolean;
  investment_value?: number | string;
  current_value?: number | string;
  returns?: number | string;
  return_pct?: number | string;
  holdings?: number | string;
  created_at?: string;
  combained_portfilio?: boolean;
};

type PortfolioOption = {
  _id: string;
  name: string;
  parent_id: string;
};

const PORTFOLIO_PAGE_SIZE = 15;
const UP_TEXT = "text-green-600 dark:text-green-400";
const DOWN_TEXT = "text-red-500 dark:text-red-400";

type PortfolioSummaryPage = {
  items: PortfolioSummary[];
  total: number;
  hasMore: boolean;
};

async function fetchPortfolioSummaryPage(
  portfolioMasterId = "",
  skip = 0,
  limit = PORTFOLIO_PAGE_SIZE,
): Promise<PortfolioSummaryPage> {
  const normalizedId = String(portfolioMasterId || "").trim();
  const params = new URLSearchParams();
  if (normalizedId) params.set("portfolio_master_id", normalizedId);
  params.set("skip", String(Math.max(0, skip)));
  params.set("limit", String(Math.max(1, limit)));

  const response = await authFetch(`${SIGMA_API_BASE}/portfolio_summary?${params.toString()}`);
  const json = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error((json && (json.detail || json.message)) || "Unable to load portfolios.");
  }
  const items: PortfolioSummary[] = Array.isArray(json)
    ? json
    : Array.isArray(json?.items)
      ? json.items
      : [];
  const total = Number(json?.total ?? items.length) || items.length;
  const hasMore = typeof json?.has_more === "boolean" ? json.has_more : skip + items.length < total;
  return { items, total, hasMore };
}

function scopeCss(css: string, scope: string) {
  return css.replace(/(^|[{}])\s*([^@{}][^{]*)\{/g, (match, prefix: string, selectors: string) => {
    const scopedSelectors = selectors
      .split(",")
      .map((selector) => selector.trim())
      .filter(Boolean)
      .map((selector) => (selector.startsWith(scope) ? selector : `${scope} ${selector}`))
      .join(", ");
    if (!scopedSelectors) return match;
    return `${prefix}\n  ${scopedSelectors} {`;
  });
}

function formatCurrency(value: unknown) {
  const amount = Number(value);
  const safeValue = Number.isFinite(amount) ? amount : 0;
  return `₹${safeValue.toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function formatNumber(value: unknown) {
  const numeric = Number(value);
  const safeValue = Number.isFinite(numeric) ? numeric : 0;
  return safeValue.toLocaleString("en-IN");
}

function formatDateTime(value: Date) {
  return new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(value);
}


function getDetailPath(item: PortfolioSummary) {
  const id = encodeURIComponent(String(item.portfolio_id ?? ""));
  if (item.combained_portfilio) {
    return `/scanner/portfolio/combainedDetailPortfolio/${id}`;
  }
  return `/scanner/portfolio/detailPortfolio/${id}`;
}

function ArrowIcon({ positive }: { positive: boolean }) {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <path
        d={positive ? "M10 4l5 6h-3v6H8v-6H5l5-6z" : "M10 16l-5-6h3V4h4v6h3l-5 6z"}
        fill="currentColor"
      />
    </svg>
  );
}

function DeleteIcon() {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <path d="M6 7h1v8H6V7zm3 0h1v8H9V7zm4 0h1v8h-1V7z" fill="currentColor" />
      <path d="M4 5h12v1H4V5zm3-2h6l1 2H6l1-2zm-1 3h8l-.7 10.1a1 1 0 01-1 .9H7.7a1 1 0 01-1-.9L6 6z" stroke="currentColor" strokeWidth="1.2" />
    </svg>
  );
}

function EyeIcon() {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <path
        d="M1.7 10s3.1-5 8.3-5 8.3 5 8.3 5-3.1 5-8.3 5-8.3-5-8.3-5Z"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
      <circle cx="10" cy="10" r="2.6" stroke="currentColor" strokeWidth="1.4" />
    </svg>
  );
}

function Spinner() {
  return <span className="scanner-portfolio-spinner" aria-hidden="true" />;
}

export default function ScannerPortfolioPage() {
  const navigate = useNavigate();
  const [portfolios, setPortfolios] = useState<PortfolioSummary[]>([]);
  const [portfolioOptions, setPortfolioOptions] = useState<PortfolioOption[]>([]);
  const [selectedPortfolioId, setSelectedPortfolioId] = useState("all");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState<ToastMessage | null>(null);
  const [refreshSeconds, setRefreshSeconds] = useState(5);
  const [countdown, setCountdown] = useState(5);
  const [currentDate, setCurrentDate] = useState(() => new Date());
  const [confirmDelete, setConfirmDelete] = useState<PortfolioSummary | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [trendView, setTrendView] = useState<PortfolioSummary | null>(null);
  const closeTrendView = useCallback(() => setTrendView(null), []);
  const [totalCount, setTotalCount] = useState<number | null>(null);
  const [hasMore, setHasMore] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const loadedCountRef = useRef(PORTFOLIO_PAGE_SIZE);
  const sentinelRef = useRef<HTMLDivElement | null>(null);

  function showSuccessNotice(message: string) {
    setNotice({
      id: Date.now(),
      message,
      variant: "success",
    });
  }

  const loadedTotals = useMemo(() => {
    return portfolios.reduce<{ investment: number; current: number; returns: number }>(
      (acc, item) => {
        acc.investment += Number(item.investment_value) || 0;
        acc.current += Number(item.current_value) || 0;
        acc.returns += Number(item.returns) || 0;
        return acc;
      },
      { investment: 0, current: 0, returns: 0 },
    );
  }, [portfolios]);

  const reloadVisiblePortfolios = useCallback(async () => {
    const activePortfolioId = selectedPortfolioId === "all" ? "" : selectedPortfolioId;
    const limit = Math.max(loadedCountRef.current, PORTFOLIO_PAGE_SIZE);
    const page = await fetchPortfolioSummaryPage(activePortfolioId, 0, limit);
    setPortfolios(page.items);
    setHasMore(page.hasMore);
    setTotalCount(page.total);
  }, [selectedPortfolioId]);

  const loadMore = useCallback(async () => {
    if (loadingMore || !hasMore || loading) return;
    setLoadingMore(true);
    try {
      const activePortfolioId = selectedPortfolioId === "all" ? "" : selectedPortfolioId;
      const page = await fetchPortfolioSummaryPage(activePortfolioId, portfolios.length, PORTFOLIO_PAGE_SIZE);
      setPortfolios((prev) => [...prev, ...page.items]);
      setHasMore(page.hasMore);
      setTotalCount(page.total);
    } catch (fetchError) {
      setError(fetchError instanceof Error ? fetchError.message : "Unable to load more portfolios.");
    } finally {
      setLoadingMore(false);
    }
  }, [loadingMore, hasMore, loading, selectedPortfolioId, portfolios.length]);

  // Reset to a fresh first page (top 15) whenever the portfolio filter changes.
  useEffect(() => {
    let active = true;
    loadedCountRef.current = PORTFOLIO_PAGE_SIZE;
    setPortfolios([]);
    setHasMore(true);
    setError("");
    setLoading(true);

    fetchPortfolioSummaryPage(selectedPortfolioId === "all" ? "" : selectedPortfolioId, 0, PORTFOLIO_PAGE_SIZE)
      .then((page) => {
        if (!active) return;
        setPortfolios(page.items);
        setHasMore(page.hasMore);
        setTotalCount(page.total);
      })
      .catch((fetchError) => {
        if (!active) return;
        setError(fetchError instanceof Error ? fetchError.message : "Unable to load portfolios.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [selectedPortfolioId]);

  // Keep the "currently visible window" size so periodic refreshes don't collapse
  // rows the user has already lazy-loaded back down to the first page.
  useEffect(() => {
    loadedCountRef.current = Math.max(portfolios.length, PORTFOLIO_PAGE_SIZE);
  }, [portfolios.length]);

  // Periodic refresh: re-fetch whatever window is currently loaded (totals are
  // derived from that same loaded window, so they stay fast - no full-dataset scan).
  useEffect(() => {
    const refreshIntervalId = window.setInterval(() => {
      reloadVisiblePortfolios().catch(() => undefined);
      setCountdown(refreshSeconds);
    }, refreshSeconds * 1000);
    const countdownIntervalId = window.setInterval(() => {
      setCountdown((current) => Math.max(0, current - 1));
      setCurrentDate(new Date());
    }, 1000);

    return () => {
      window.clearInterval(refreshIntervalId);
      window.clearInterval(countdownIntervalId);
    };
  }, [refreshSeconds, reloadVisiblePortfolios]);

  // Infinite scroll: load the next page once the sentinel below the grid comes into view.
  useEffect(() => {
    const node = sentinelRef.current;
    if (!node) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) loadMore();
      },
      { rootMargin: "400px 0px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [loadMore]);

  useEffect(() => {
    let active = true;

    const loadPortfolioOptions = async () => {
      try {
        const response = await authFetch(`${SIGMA_API_BASE}/get_portfolio`);
        const json = await response.json().catch(() => []);
        if (!response.ok) {
          throw new Error((json && (json.detail || json.message)) || "Unable to load portfolio options.");
        }
        const items = Array.isArray(json) ? json : [];
        if (!active) return;
        setPortfolioOptions(
          items.map((item) => ({
            _id: String(item?._id ?? "").trim(),
            name: String(item?.name ?? "").trim(),
            parent_id: String(item?.parent_id ?? "").trim(),
          })).filter((item) => item._id && item.name),
        );
      } catch {
        if (!active) return;
        setPortfolioOptions([]);
      }
    };

    loadPortfolioOptions().catch(() => undefined);

    return () => {
      active = false;
    };
  }, []);

  const openPortfolio = (item: PortfolioSummary) => {
    const detailPath = getDetailPath(item);
    window.open(detailPath, "_blank", "noopener,noreferrer");
  };

  const openBacktest = (item: PortfolioSummary) => {
    const id = encodeURIComponent(String(item.portfolio_id ?? ""));
    if (!id) return;
    navigate(`/scanner/backtest/${id}`);
  };

  const deletePortfolio = (item: PortfolioSummary) => {
    setConfirmDelete(item);
  };

  const handleConfirmDelete = async () => {
    if (!confirmDelete?.portfolio_id) return;
    setDeleting(true);
    try {
      const response = await authFetch(`${SIGMA_API_BASE}/portfolio/${confirmDelete.portfolio_id}`, { method: "DELETE" });
      if (!response.ok) {
        const json = await response.json().catch(() => ({}));
        throw new Error(json?.detail || json?.message || "Delete failed.");
      }
      setPortfolios((prev) => prev.filter((p) => p.portfolio_id !== confirmDelete.portfolio_id));
      setTotalCount((prev) => (prev !== null ? Math.max(0, prev - 1) : prev));
      setConfirmDelete(null);
      showSuccessNotice("Portfolio deleted successfully.");
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : "Delete failed.");
      setConfirmDelete(null);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <>
      <PageMeta title="Scanner Portfolio" description="Sigma scanner portfolio summary" />
      <div className="scanner-portfolio-page">
        <style>{scopeCss(PORTFOLIO_PAGE_CSS, ".scanner-portfolio-page")}</style>
        <PageBreadcrumb pageTitle="Portfolio">
          <span className="scanner-portfolio-now">{formatDateTime(currentDate)}</span>
          <span className="scanner-portfolio-countdown">Update in 00:{String(countdown).padStart(2, "0")}</span>
          <select
            className="scanner-portfolio-refresh-select"
            value={refreshSeconds}
            onChange={(event) => {
              const nextValue = Number(event.target.value) || 5;
              setRefreshSeconds(nextValue);
              setCountdown(nextValue);
            }}
          >
            {REFRESH_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="scanner-portfolio-refresh"
            onClick={async () => {
              setCountdown(refreshSeconds);
              if (!portfolios.length) setLoading(true);
              setError("");
              try {
                await reloadVisiblePortfolios();
              } catch (refreshError) {
                setError(refreshError instanceof Error ? refreshError.message : "Unable to load portfolios.");
              } finally {
                setLoading(false);
              }
            }}
            disabled={loading}
            title="Refresh now"
            aria-label="Refresh now"
          >
            <RefreshCw size={17} className={loading ? "sp-spin" : ""} aria-hidden="true" />
          </button>
        </PageBreadcrumb>

        <div className="scanner-portfolio-shell">
          <div className="sp-layout">
            <aside className="sp-sidebar">
              <PortfolioTreeNav
                portfolios={portfolioOptions.map((o) => ({ value: o._id, label: o.name, parentId: o.parent_id }))}
                selected={selectedPortfolioId}
                onSelect={setSelectedPortfolioId}
              />
            </aside>
            <div className="sp-content">
              <section className="nx-stagger grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                {[
                  { label: "Total Portfolios", value: formatNumber(totalCount ?? portfolios.length), icon: Layers, tone: "text-heading" },
                  { label: "Total Investment", value: formatCurrency(loadedTotals.investment), icon: Wallet, tone: "text-heading" },
                  { label: "Current Value", value: formatCurrency(loadedTotals.current), icon: Briefcase, tone: "text-heading" },
                  {
                    label: "Net Returns",
                    value: formatCurrency(loadedTotals.returns),
                    icon: loadedTotals.returns >= 0 ? TrendingUp : TrendingDown,
                    tone: loadedTotals.returns >= 0 ? UP_TEXT : DOWN_TEXT,
                    sub: loadedTotals.investment > 0 ? `${((loadedTotals.returns / loadedTotals.investment) * 100).toFixed(2)}%` : undefined,
                  },
                ].map((k) => (
                  <div key={k.label} className="nx-stat-card rounded-xl border border-border bg-card px-4 py-3 shadow-[0_1px_2px_rgba(16,24,40,0.05)]">
                    <div className="flex items-center justify-between gap-2">
                      <div className="truncate text-[11.5px] font-semibold uppercase tracking-wide text-muted">{k.label}</div>
                      <k.icon className="size-[15px] shrink-0 text-muted" aria-hidden="true" />
                    </div>
                    <div className="mt-1 flex items-baseline justify-between gap-2">
                      <span className={`font-heading text-[20px] font-bold leading-tight tabular-nums ${k.tone}`}>{k.value}</span>
                      {k.sub ? <span className="text-[11px] text-muted">{k.sub}</span> : null}
                    </div>
                  </div>
                ))}
              </section>

              <StatusToast toast={notice} onClose={() => setNotice(null)} />
              {trendView ? (
                <PortfolioTrendPopup
                  title={trendView.strategy_name || trendView.portfolio_name || "Portfolio"}
                  url={`${SIGMA_API_BASE}/portfolioTrend/${encodeURIComponent(String(trendView.portfolio_id ?? ""))}`}
                  liveUrl={`${SIGMA_API_BASE}/live_prices/${trendView.combained_portfilio ? "combained_strategy" : "strategy"}/${encodeURIComponent(String(trendView.portfolio_id ?? ""))}`}
                  onOpenFull={() => openPortfolio(trendView)}
                  onClose={closeTrendView}
                />
              ) : null}
              {error ? <div className="scanner-portfolio-error">{error}</div> : null}

              {confirmDelete ? (
                <div className="sp-confirm-overlay" role="dialog" aria-modal="true">
                  <div className="sp-confirm-box">
                    <h3 className="sp-confirm-title">Delete Portfolio</h3>
                    <p className="sp-confirm-msg">
                      <strong>{confirmDelete.portfolio_name || "This portfolio"}</strong> permanently delete ஆகும். Undo முடியாது.
                    </p>
                    <div className="sp-confirm-actions">
                      <button
                        type="button"
                        className="sp-confirm-cancel"
                        onClick={() => setConfirmDelete(null)}
                        disabled={deleting}
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        className="sp-confirm-delete"
                        onClick={handleConfirmDelete}
                        disabled={deleting}
                      >
                        {deleting ? "Deleting…" : "Delete"}
                      </button>
                    </div>
                  </div>
                </div>
              ) : null}

              {loading ? (
                <div className="scanner-portfolio-loading">
                  <Spinner />
                  <p>Loading portfolios…</p>
                </div>
              ) : portfolios.length === 0 ? (
                <div className="scanner-portfolio-empty">
                  <h3>No portfolios found</h3>
                  <p>Selected portfolio-la irukura strategies inga display aagum.</p>
                </div>
              ) : (
                <div className="scanner-portfolio-grid">
                  {portfolios.map((item, index) => {
                    const returns = Number(item.returns) || 0;
                    const positive = returns >= 0;

                    return (
                      <article key={`${item.portfolio_id || item.portfolio_name || "portfolio"}-${index}`} className="scanner-portfolio-card">
                        <div className="scanner-portfolio-card-top">
                          <div className="scanner-portfolio-card-header">
                            <div className="scanner-portfolio-title-wrap">
                              <h2 title={item.strategy_name || item.portfolio_name || "Untitled Portfolio"}>{item.strategy_name || item.portfolio_name || "Untitled Portfolio"}</h2>
                            </div>
                            {item.is_live === false ? <span className="scanner-portfolio-status-badge">Virtual</span> : null}
                          </div>
                        </div>

                        <div className="scanner-portfolio-card-body">
                          <div className="scanner-portfolio-pair scanner-portfolio-pair-head">
                            <div>
                              <span>Investment</span>
                            </div>
                            <div className="align-right">
                              <span>Current Value</span>
                            </div>
                          </div>
                          <div className="scanner-portfolio-pair scanner-portfolio-pair-values">
                            <div>
                              <strong>{formatCurrency(item.investment_value)}</strong>
                            </div>
                            <div className="align-right">
                              <strong>{formatCurrency(item.current_value)}</strong>
                            </div>
                          </div>

                          <div className="scanner-portfolio-divider" />

                          <div className="scanner-portfolio-pair scanner-portfolio-pair-head">
                            <div>
                              <span>Returns</span>
                            </div>
                            <div className="align-right">
                              <span>Holdings</span>
                            </div>
                          </div>
                          <div className="scanner-portfolio-pair scanner-portfolio-metrics">
                            <div>
                              <strong className={positive ? "positive" : "negative"}>
                                <span className="scanner-portfolio-return-icon">
                                  <ArrowIcon positive={positive} />
                                </span>
                                {formatCurrency(returns)}
                                <em>({(Number(item.return_pct) || 0).toFixed(2)}%)</em>
                              </strong>
                            </div>
                            <div className="align-right">
                              <strong className="sp-holdings-badge">{formatNumber(item.holdings)}</strong>
                            </div>
                          </div>
                        </div>

                        <div className="scanner-portfolio-cta-wrap">
                          <button
                            type="button"
                            className="scanner-portfolio-backtest-action icon-btn"
                            aria-label={`Open backtest for ${item.portfolio_name || "portfolio"}`}
                            title="Backtest"
                            onClick={() => openBacktest(item)}
                          >
                            <EyeIcon />
                          </button>
                          <button
                            type="button"
                            className="scanner-portfolio-backtest-action"
                            aria-label={`Portfolio trend of ${item.portfolio_name || "portfolio"}`}
                            title="Portfolio trend"
                            onClick={() => setTrendView(item)}
                          >
                            <LineChart size={20} aria-hidden="true" />
                          </button>
                          <button type="button" className="view-btn view-btn-full" onClick={() => openPortfolio(item)}>
                            View Portfolio
                            <span aria-hidden="true">→</span>
                          </button>
                          <button
                            type="button"
                            className="scanner-portfolio-delete-action"
                            aria-label={`Delete ${item.portfolio_name || "portfolio"}`}
                            onClick={() => deletePortfolio(item)}
                          >
                            <DeleteIcon />
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}

              {!loading && portfolios.length > 0 ? (
                <div ref={sentinelRef} className="scanner-portfolio-load-more">
                  {loadingMore ? (
                    <>
                      <Spinner />
                      <span>Loading more…</span>
                    </>
                  ) : hasMore ? null : (
                    <span>All portfolios loaded.</span>
                  )}
                </div>
              ) : null}
            </div>
          </div>
        </div>
      </div>
    </>
  );
}

const PORTFOLIO_PAGE_CSS = `
.sp-confirm-overlay {
  position: fixed;
  inset: 0;
  z-index: 999;
  background: rgba(15, 23, 42, 0.35);
  backdrop-filter: blur(6px);
  -webkit-backdrop-filter: blur(6px);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
}

.sp-confirm-box {
  background: var(--nx-card);
  border: 1px solid rgb(var(--nx-primary-rgb) / 0.45);
  border-radius: 18px;
  padding: 28px 28px 24px;
  width: min(440px, calc(100vw - 32px));
  box-shadow: 0 20px 60px rgba(15, 23, 42, 0.2);
}

.sp-confirm-title {
  margin: 0 0 10px;
  font-size: 18px;
  font-weight: 700;
  color: var(--nx-heading);
}

.sp-confirm-msg {
  margin: 0 0 22px;
  font-size: 14px;
  color: var(--nx-body);
  line-height: 1.6;
}

.sp-confirm-actions {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
}

.sp-confirm-cancel,
.sp-confirm-delete {
  border-radius: 7px;
  padding: 10px 20px;
  font-size: 14px;
  font-weight: 600;
  cursor: pointer;
  transition: opacity 0.15s ease, transform 0.15s ease;
}

.sp-confirm-cancel {
  border: 1px solid rgb(var(--nx-primary-rgb) / 0.45);
  background: var(--nx-card);
  color: var(--nx-heading);
}

.sp-confirm-cancel:hover:not(:disabled) {
  background: var(--nx-surface);
}

.sp-confirm-delete {
  border: 1px solid #ef4444;
  background: #ef4444;
  color: #fff;
}

.sp-confirm-delete:hover:not(:disabled) {
  background: #dc2626;
  transform: translateY(-1px);
}

.sp-confirm-cancel:disabled,
.sp-confirm-delete:disabled {
  opacity: 0.6;
  cursor: wait;
}

.scanner-portfolio-page {
  position: relative;
}

.scanner-portfolio-page::before {
  display: none;
}

.scanner-portfolio-shell {
  display: grid;
  gap: 16px;
  border-radius: 14px;
  background: var(--nx-surface);
  padding: 4px 0 12px;
}

.scanner-portfolio-now {
  font-size: 13px;
  color: var(--nx-body);
}

.scanner-portfolio-countdown {
  font-size: 13px;
  color: var(--nx-primary);
  font-weight: 600;
  border: 1px solid transparent;
  border-radius: 999px;
  background: rgb(var(--nx-primary-rgb) / 0.10);
  padding: 6px 12px;
}

.scanner-portfolio-refresh-select {
  border: 1px solid var(--nx-border);
  border-radius: 8px;
  padding: 8px 12px;
  font-size: 13px;
  color: var(--nx-heading);
  background: var(--nx-card);
  outline: none;
}

.sp-layout {
  display: grid;
  grid-template-columns: 260px minmax(0, 1fr);
  align-items: start;
  gap: 16px;
}

.sp-sidebar {
  position: sticky;
  top: 16px;
}

.sp-content {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 16px;
}

/* round refresh icon; it turns on hover and spins while loading */
.scanner-portfolio-refresh {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  border-radius: 999px;
  border: 1px solid var(--nx-border);
  background: var(--nx-card);
  color: var(--nx-primary);
  cursor: pointer;
  transition: background 0.18s ease, color 0.18s ease, border-color 0.18s ease;
}

.scanner-portfolio-refresh svg {
  transition: transform 0.35s ease;
}

.scanner-portfolio-refresh:hover:not(:disabled) {
  background: var(--nx-primary);
  border-color: var(--nx-primary);
  color: #fff;
}

.scanner-portfolio-refresh:hover:not(:disabled) svg {
  transform: rotate(180deg);
}

.scanner-portfolio-refresh:disabled {
  opacity: 0.65;
  cursor: wait;
}

.sp-spin {
  animation: scanner-portfolio-spin 0.9s linear infinite;
}

.scanner-portfolio-load-more {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  padding: 18px 0 6px;
  color: var(--nx-body);
  font-size: 13px;
}

.scanner-portfolio-load-more .scanner-portfolio-spinner {
  width: 20px;
  height: 20px;
  border-width: 3px;
  margin-bottom: 0;
}

.scanner-portfolio-notice,
.scanner-portfolio-error,
.scanner-portfolio-empty,
.scanner-portfolio-loading {
  border-radius: 14px;
  padding: 20px 22px;
  background: var(--nx-card);
  border: 1px solid rgb(var(--nx-primary-rgb) / 0.45);
  box-shadow: 0 4px 14px rgba(15, 23, 42, 0.08);
}

.scanner-portfolio-notice {
  color: #8a5a00;
  background: rgb(245 158 11 / 0.12);
  border-color: rgb(245 158 11 / 0.35);
}

.scanner-portfolio-error {
  color: #b42318;
  background: rgb(239 68 68 / 0.12);
  border-color: rgb(239 68 68 / 0.35);
}

.scanner-portfolio-loading,
.scanner-portfolio-empty {
  display: grid;
  place-items: center;
  text-align: center;
  min-height: 260px;
}

.scanner-portfolio-empty h3 {
  margin: 0 0 8px;
  font-size: 20px;
  color: var(--nx-heading);
}

.scanner-portfolio-empty p,
.scanner-portfolio-loading p {
  margin: 0;
  color: var(--nx-body);
}

.scanner-portfolio-spinner {
  width: 46px;
  height: 46px;
  border-radius: 999px;
  border: 4px solid var(--nx-border);
  border-top-color: var(--nx-primary);
  animation: scanner-portfolio-spin 0.9s linear infinite;
  margin-bottom: 14px;
}

@keyframes scanner-portfolio-spin {
  to {
    transform: rotate(360deg);
  }
}

/* as many cards per row as fit at a readable width: the count follows the space the cards really have
   (the sidebar included), not the screen width, so a card is never squeezed until its text overlaps */
.scanner-portfolio-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 340px), 1fr));
  gap: 18px;
}

.scanner-portfolio-card {
  overflow: hidden;
  min-height: 100%;
  display: flex;
  flex-direction: column;
  padding: 0;
  border-radius: 14px;
  background: var(--nx-card);
  border: 1px solid var(--nx-border);
  box-shadow: 0 1px 3px rgba(15, 23, 42, 0.06);
  transition: transform 0.22s ease, box-shadow 0.22s ease, border-color 0.22s ease;
}

.scanner-portfolio-card::before {
  display: none;
}

.scanner-portfolio-card:hover {
  transform: translateY(-3px);
  border-color: rgb(var(--nx-primary-rgb) / 0.55);
  box-shadow: 0 16px 30px -18px rgb(var(--nx-primary-rgb) / 0.6);
}

.scanner-portfolio-card-top {
  padding: 14px 18px;
  border-bottom: 1px solid var(--nx-border);
  background: linear-gradient(90deg, rgb(var(--nx-primary-rgb) / 0.12), rgb(var(--nx-primary-rgb) / 0.02));
}

.scanner-portfolio-card-header,
.scanner-portfolio-pair,
.scanner-portfolio-card-footer {
  display: flex;
  justify-content: space-between;
  gap: 12px;
}

.scanner-portfolio-card-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
}

.scanner-portfolio-title-wrap {
  display: flex;
  align-items: flex-start;
  min-width: 0;
  flex: 1;
}

.scanner-portfolio-status-badge {
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 3px 9px;
  color: #dc2626;
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.02em;
  white-space: nowrap;
  border-radius: 999px;
  background: rgb(220 38 38 / 0.10);
}

.scanner-portfolio-status-badge::before {
  content: "";
  width: 8px;
  height: 8px;
  border-radius: 999px;
  background: currentColor;
  box-shadow: 0 0 0 0 rgba(220, 38, 38, 0.45);
  animation: scanner-portfolio-status-blink 1.2s ease-in-out infinite;
}

@keyframes scanner-portfolio-status-blink {
  0% {
    opacity: 1;
    box-shadow: 0 0 0 0 rgba(220, 38, 38, 0.45);
  }

  70% {
    opacity: 0.35;
    box-shadow: 0 0 0 6px rgba(220, 38, 38, 0);
  }

  100% {
    opacity: 1;
    box-shadow: 0 0 0 0 rgba(220, 38, 38, 0);
  }
}

.scanner-portfolio-card-header > div:first-child {
  min-width: 0;
  flex: 1;
}

.scanner-portfolio-card-body {
  padding: 16px 18px 0;
}

.scanner-portfolio-card-header h2 {
  margin: 0;
  max-width: 100%;
  font-size: 15px;
  line-height: 1.2;
  letter-spacing: 0;
  font-weight: 700;
  color: var(--nx-heading);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.scanner-portfolio-divider {
  height: 1px;
  margin: 16px 0;
  background: var(--nx-surface-alt);
}

.scanner-portfolio-pair span {
  display: block;
  color: var(--nx-body);
  font-size: 12px;
  font-weight: 500;
}

.scanner-portfolio-pair-head {
  align-items: center;
}

.scanner-portfolio-pair-values strong {
  margin-top: 0;
}

.scanner-portfolio-pair > div {
  min-width: 0;
}

.scanner-portfolio-pair strong {
  display: inline-flex;
  flex-wrap: wrap;
  max-width: 100%;
  overflow-wrap: anywhere;
  align-items: center;
  gap: 4px 8px;
  margin-top: 8px;
  font-size: 17px;
  line-height: 1.2;
  letter-spacing: -0.02em;
  color: var(--nx-heading);
}

.scanner-portfolio-metrics strong {
  font-size: 16px;
  flex-wrap: wrap;
}

.scanner-portfolio-pair em {
  font-style: normal;
  font-size: 12px;
  font-weight: 700;
}

/* small label style, and Holdings as a badge */
.scanner-portfolio-pair-head span {
  font-size: 11px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.06em;
}

.scanner-portfolio-metrics {
  align-items: center;
}

.scanner-portfolio-metrics > .align-right {
  flex-shrink: 0;
}

.scanner-portfolio-metrics strong.sp-holdings-badge {
  justify-content: center;
  min-width: 36px;
  padding: 3px 11px;
  border-radius: 999px;
  border: 1px solid rgb(var(--nx-primary-rgb) / 0.35);
  background: rgb(var(--nx-primary-rgb) / 0.10);
  color: var(--nx-primary);
  font-size: 13px;
}

.align-right {
  text-align: right;
}

.positive {
  color: #0f9f6e !important;
}

.negative {
  color: #d64545 !important;
}

.scanner-portfolio-return-icon {
  display: inline-flex;
  width: 18px;
  height: 18px;
}

.scanner-portfolio-return-icon svg,
.icon-btn svg {
  width: 100%;
  height: 100%;
}

.view-btn,
.scanner-portfolio-backtest-action,
.scanner-portfolio-delete-action {
  cursor: pointer;
  transition: transform 0.18s ease, opacity 0.18s ease, background 0.18s ease, border-color 0.18s ease;
  width: 42px;
  border-radius: 8px;
  background: rgb(239 68 68 / 0.08);
  border: 1px solid rgb(239 68 68 / 0.20);
}

.view-btn {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 10px 16px;
  border-radius: 7px;
  border: 1px solid rgb(var(--nx-primary-rgb) / 0.45);
  background: var(--nx-card);
  color: var(--nx-heading);
  font-size: 13px;
  font-weight: 600;
}

.scanner-portfolio-cta-wrap {
  margin-top: auto;
  padding: 18px;
  display: flex;
  align-items: center;
  gap: 8px;
}

/* the three icon buttons keep their size; the wide button gives way, never the other way round */
.scanner-portfolio-cta-wrap > button {
  flex-shrink: 0;
}

.scanner-portfolio-cta-wrap > .view-btn-full {
  flex-shrink: 1;
  min-width: 0;
  padding-inline: 10px;
  white-space: nowrap;
}

.view-btn-full {
  justify-content: center;
  flex: 1;
  border: 1px solid rgb(var(--nx-primary-rgb) / 0.45);
  background: var(--nx-card);
  color: var(--nx-heading);
  box-shadow: none;
}

.scanner-portfolio-delete-action {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 37px;
  height: 42px;
  border-radius: 7px;
  background: rgb(239 68 68 / 0.12);
  color: #ef4444;
  border: 1px solid rgb(239 68 68 / 0.35);
}

.scanner-portfolio-backtest-action {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 42px;
  height: 42px;
  border-radius: 8px;
  background: rgb(var(--nx-primary-rgb) / 0.08);
  color: var(--nx-primary);
  border: 1px solid var(--nx-border);
}

.scanner-portfolio-backtest-action:hover {
  transform: translateY(-2px);
  background: var(--nx-surface-alt);
}

.scanner-portfolio-delete-action:hover {
  transform: translateY(-2px);
  background: rgb(239 68 68 / 0.12);
}

.scanner-portfolio-backtest-action svg {
  width: 22px;
  height: 22px;
}

.scanner-portfolio-delete-action svg {
  width: 20px;
  height: 20px;
}

.view-btn:hover {
  transform: translateY(-2px);
  background: var(--nx-surface);
}

.view-btn-full:hover {
  background: var(--nx-card);
}

@media (max-width: 1000px) {
  .sp-layout {
    grid-template-columns: minmax(0, 1fr);
  }

  .sp-sidebar {
    position: static;
  }
}

@media (max-width: 768px) {
  .scanner-portfolio-card-header,
  .scanner-portfolio-pair {
    flex-direction: column;
  }

  .scanner-portfolio-cta-wrap {
    flex-direction: row;
  }

  .align-right {
    text-align: left;
  }

  .view-btn {
    justify-content: center;
    width: 100%;
  }
}
`;
