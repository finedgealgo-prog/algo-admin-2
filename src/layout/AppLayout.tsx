import type React from "react";
import { Navigate, Outlet, useLocation } from "react-router";
import { useAuth } from "../context/AuthContext";
import { INVESTOR_PATHS } from "./navItems";
import TopMenu from "./TopMenu";
import { useSmoothScroll } from "../hooks/useSmoothScroll";

/** Logged-in shell: top menu + the routed page. */
const AppLayout: React.FC = () => {
  // the landing page's smooth wheel scrolling, on every logged-in page
  useSmoothScroll();
  const { user } = useAuth();
  const { pathname } = useLocation();
  // investors may only open PnL Analysis and Positions — anything else lands on PnL Analysis
  if (user?.role === "investor" && !INVESTOR_PATHS.includes(pathname)) {
    return <Navigate to={INVESTOR_PATHS[0]} replace />;
  }
  return (
    <div className="flex min-h-screen flex-col bg-surface font-body text-body transition-colors duration-300">
      <TopMenu />
      <div className="w-full min-h-0 flex-1 p-4 md:p-6">
        <Outlet />
      </div>
    </div>
  );
};

export default AppLayout;
