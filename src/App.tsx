import { lazy, Suspense } from "react";
import { BrowserRouter as Router, Routes, Route } from "react-router";
import PrivateRoute from "./components/auth/PrivateRoute";
import { SubscriptionProvider } from "./context/SubscriptionContext";
import AppLayout from "./layout/AppLayout";
import { APP_PATHS } from "./layout/navItems";
const SignIn = lazy(() => import("./pages/AuthPages/SignIn"));
const SignUp = lazy(() => import("./pages/AuthPages/SignUp"));
const Landing = lazy(() => import("./pages/Landing/Landing"));
const AlgoTestPositions = lazy(() => import("./pages/AlgoTrade/AlgoTestPositions"));
const FastForward2 = lazy(() => import("./pages/AlgoTrade/FastForward2"));
const CryptoPnlAnalysis = lazy(() => import("./pages/crypto/CryptoPnlAnalysis"));
const Investors = lazy(() => import("./pages/Investors/Investors"));
const ApiAccounts = lazy(() => import("./pages/Investors/ApiAccounts"));
const ModulePage = lazy(() => import("./pages/OtherPage/ModulePage"));
const NotFound = lazy(() => import("./pages/OtherPage/NotFound"));

const PORTED_PATHS = new Set(["/algotest-positions", "/fast-forward_2", "/crypto/pnl-analysis"]);

export default function App() {
  return (
    <Router>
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
            <Route path="/investors" element={<Investors />} />
            <Route path="/investors/accounts" element={<ApiAccounts />} />

            {/* Menu pages not moved over from algo-admin yet */}
            {APP_PATHS.filter((path) => !PORTED_PATHS.has(path)).map((path) => (
              <Route key={path} path={path} element={<ModulePage />} />
            ))}
          </Route>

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
