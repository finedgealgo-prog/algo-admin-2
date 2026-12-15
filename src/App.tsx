import { lazy, Suspense } from "react";
import { BrowserRouter as Router, Routes, Route } from "react-router";
import PrivateRoute from "./components/auth/PrivateRoute";
import { SubscriptionProvider } from "./context/SubscriptionContext";
import AppLayout from "./layout/AppLayout";
import { APP_PATHS } from "./layout/navItems";
import { PRIVACY, REFUND, TERMS } from "./pages/Legal/legalContent";
const SignIn = lazy(() => import("./pages/AuthPages/SignIn"));
const SignUp = lazy(() => import("./pages/AuthPages/SignUp"));
const Landing = lazy(() => import("./pages/Landing/Landing"));
const LegalPage = lazy(() => import("./pages/Legal/LegalPage"));
const AlgoTestPositions = lazy(() => import("./pages/AlgoTrade/AlgoTestPositions"));
const FastForward2 = lazy(() => import("./pages/AlgoTrade/FastForward2"));
const CryptoPnlAnalysis = lazy(() => import("./pages/crypto/CryptoPnlAnalysis"));
const CryptoDailyReport = lazy(() => import("./pages/crypto/CryptoDailyReport"));
const CryptoBacktestTabs = lazy(() => import("./pages/crypto/CryptoBacktestTabs"));
const CryptoBacktestUpload = lazy(() => import("./pages/crypto/CryptoBacktestUpload"));
const CryptoStrategyScan = lazy(() => import("./pages/crypto/CryptoStrategyScan"));
const CryptoAlgotestAccounts = lazy(() => import("./pages/crypto/CryptoAlgotestAccounts"));
const Investors = lazy(() => import("./pages/Investors/Investors"));
const ApiAccounts = lazy(() => import("./pages/Investors/ApiAccounts"));
const InvestorHistory = lazy(() => import("./pages/Investors/InvestorHistory"));
const ProfilePage = lazy(() => import("./pages/Profile/Profile"));
const MenuManagement = lazy(() => import("./pages/Admin/MenuManagement"));
const ScannerConfig = lazy(() => import("./pages/Investors/ScannerConfig"));
const MyInvestment = lazy(() => import("./pages/Investors/MyInvestment"));
const EodScorePage = lazy(() => import("./pages/scanner/EodScore"));
const BeesRatioPage = lazy(() => import("./pages/scanner/BeesRatio"));
const ScannerBacktestPage = lazy(() => import("./pages/scanner/ScannerBacktest"));
const CombainedBacktestPage = lazy(() => import("./pages/scanner/CombainedBacktest"));
const MultiStrategyPage = lazy(() => import("./pages/scanner/MultiStrategy"));
const FundamentalsPage = lazy(() => import("./pages/scanner/Fundamentals"));
const SyncStatusPage = lazy(() => import("./pages/scanner/SyncStatus"));
const ScannerPortfolioPage = lazy(() => import("./pages/scanner/Portfolio"));
const ScannerPortfolioDetailPage = lazy(() => import("./pages/scanner/PortfolioDetail"));
const ModulePage = lazy(() => import("./pages/OtherPage/ModulePage"));
const NotFound = lazy(() => import("./pages/OtherPage/NotFound"));

const PORTED_PATHS = new Set(["/algotest-positions", "/fast-forward_2", "/crypto/pnl-analysis", "/crypto/daily-report", "/crypto/strategy-backtest", "/crypto/backtest-upload", "/crypto/strategy", "/crypto/algotest-accounts", "/scanner/eod-score", "/scanner/bees-ratio", "/scanner/portfolio", "/scanner/backtest", "/scanner/multi-strategy", "/scanner/combained-backtest", "/scanner/fundamentals", "/investors/scanner-config", "/scanner/sync-status", "/admin/menus"]);

export default function App() {
  return (
    // served under VITE_BASE_PATH in production (e.g. /algo-2); "/" locally
    <Router basename={import.meta.env.BASE_URL.replace(/\/$/, "") || "/"}>
      <Suspense fallback={null}>
        <Routes>
          <Route index path="/" element={<Landing />} />

          {/* Dashboard Layout: every top-menu page, signed-in users only */}
          <Route
            element={
              <PrivateRoute>
                <SubscriptionProvider>
                  <AppLayout />
                </SubscriptionProvider>
              </PrivateRoute>
            }
          >
            <Route path="/algotest-positions" element={<AlgoTestPositions />} />
            <Route path="/fast-forward_2" element={<FastForward2 />} />
            <Route path="/crypto/pnl-analysis" element={<CryptoPnlAnalysis />} />
            <Route path="/crypto/daily-report" element={<CryptoDailyReport />} />
            <Route path="/crypto/strategy-backtest" element={<CryptoBacktestTabs />} />
            <Route path="/crypto/backtest-upload" element={<CryptoBacktestUpload />} />
            <Route path="/crypto/strategy" element={<CryptoStrategyScan />} />
            <Route path="/crypto/algotest-accounts" element={<CryptoAlgotestAccounts />} />
            <Route path="/investors" element={<Investors />} />
            <Route path="/investors/accounts" element={<ApiAccounts />} />
            <Route path="/investors/history" element={<InvestorHistory />} />
            <Route path="/investors/scanner-config" element={<ScannerConfig />} />
            <Route path="/scanner/sync-status" element={<SyncStatusPage />} />
            <Route path="/admin/menus" element={<MenuManagement />} />
            <Route path="/profile" element={<ProfilePage />} />
            <Route path="/my-investment" element={<MyInvestment />} />
            {/* finEdge Scanner — ported from algo-admin, recoloured to the Nexora tokens */}
            <Route path="/scanner/eod-score" element={<EodScorePage />} />
            <Route path="/scanner/bees-ratio" element={<BeesRatioPage />} />
            <Route path="/scanner/portfolio" element={<ScannerPortfolioPage />} />
            <Route path="/scanner/portfolio/detailPortfolio/:strategyId" element={<ScannerPortfolioDetailPage />} />
            <Route path="/scanner/portfolio/combainedDetailPortfolio/:strategyId" element={<ScannerPortfolioDetailPage combined />} />
            <Route path="/scanner/backtest/:strategyId?" element={<ScannerBacktestPage />} />
            <Route path="/scanner/combained-backtest" element={<CombainedBacktestPage />} />
            <Route path="/scanner/multi-strategy" element={<MultiStrategyPage />} />
            <Route path="/scanner/fundamentals" element={<FundamentalsPage />} />

            {/* Menu pages not moved over from algo-admin yet */}
            {APP_PATHS.filter((path) => !PORTED_PATHS.has(path)).map((path) => (
              <Route key={path} path={path} element={<ModulePage />} />
            ))}
          </Route>

          {/* Public legal pages */}
          <Route path="/privacy-policy" element={<LegalPage doc={PRIVACY} />} />
          <Route path="/terms" element={<LegalPage doc={TERMS} />} />
          <Route path="/refund-policy" element={<LegalPage doc={REFUND} />} />

          {/* Auth Pages */}
          <Route path="/signin" element={<SignIn />} />
          <Route path="/signup" element={<SignUp />} />

          {/* Fallback Route */}
          <Route path="*" element={<NotFound />} />
        </Routes>
      </Suspense>
    </Router>
  );
}
