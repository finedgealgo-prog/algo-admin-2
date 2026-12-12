import type React from "react";
import { Navigate, Outlet, useLocation } from "react-router";
import { useAuth } from "../context/AuthContext";
import { INVESTOR_PATHS, investorScannerPaths } from "./navItems";
import { useAppMenus } from "../utils/appMenus";
import { useScannerAccess } from "../utils/scannerAccess";
import TopMenu from "./TopMenu";
import { useSmoothScroll } from "../hooks/useSmoothScroll";

// the one page that is not narrowed to 90%
const FULL_WIDTH_PATH = "/algotest-positions";

/** Logged-in shell: top menu + the routed page. */
const AppLayout: React.FC = () => {
  // the landing page's smooth wheel scrolling, on every logged-in page
  useSmoothScroll();
  const { user } = useAuth();
  const { pathname } = useLocation();
  const isInvestor = user?.role === "investor";
  const scannerAccess = useScannerAccess(isInvestor);
  const dynamic = useAppMenus();
  // investors may only open their own pages (and finEdge Scanner → Backtest when it is switched on
  // for them) — anything else lands on PnL Analysis
  // every login may open its own profile, whatever its menu holds
  if (isInvestor && pathname !== "/profile" && dynamic.items !== null) {
    // menus from the database: an investor may open only the pages in their own menu (and its dynamic URLs)
    if (dynamic.pending) return null;
    if (!dynamic.allows(pathname)) return <Navigate to={dynamic.firstPath} replace />;
  } else if (isInvestor && pathname !== "/profile" && !INVESTOR_PATHS.includes(pathname)) {
    // still checking access: wait on any scanner page (the allowed menus are not known yet, e.g. a
    // portfolio opened in a new tab) instead of bouncing to PnL Analysis
    if (pathname.startsWith("/scanner/") && scannerAccess === undefined) return null;
    const scannerPath = investorScannerPaths(scannerAccess).some((p) => pathname === p || pathname.startsWith(`${p}/`));
    if (!scannerPath || !scannerAccess?.menu_enabled) return <Navigate to={INVESTOR_PATHS[0]} replace />;
  }
  return (
    <div className="flex min-h-screen flex-col bg-surface font-body text-body transition-colors duration-300">
      <TopMenu />
      <div className="w-full min-h-0 flex-1 p-4 md:p-6">
        {/* pages are 98% of the screen wide; AlgoTest Positions keeps the full width */}
        <div className={pathname === FULL_WIDTH_PATH ? "w-full" : "app-page-90 mx-auto w-[98%]"}>
          <Outlet />
        </div>
      </div>
    </div>
  );
};

export default AppLayout;
