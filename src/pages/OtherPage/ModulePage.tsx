import { Link, useLocation } from "react-router";
import { ArrowRight, Boxes } from "lucide-react";
import PageMeta from "../../components/common/PageMeta";
import { findNavLabel } from "../../layout/navItems";
import { useAppMenus } from "../../utils/appMenus";

/** Stand-in for menu pages that haven't been moved over from algo-admin yet. */
export default function ModulePage() {
  const { pathname } = useLocation();
  // the name this login's own menu gives the page (each login can name its menus differently)
  const menus = useAppMenus();
  const [section, label] = menus.labelFor(pathname) ?? findNavLabel(pathname) ?? ["Dashboard", "Overview"];

  return (
    <>
      <PageMeta title={`${label} | FinEdgeAlgo`} description={`${section} – ${label}`} />
      <div className="mx-auto max-w-6xl">
        <nav className="mb-2 flex items-center gap-2 text-sm text-muted">
          <Link to="/dashboard" className="transition-colors hover:text-primary">
            Home
          </Link>
          <span>/</span>
          <span>{section}</span>
          {label !== section && (
            <>
              <span>/</span>
              <span className="font-medium text-primary">{label}</span>
            </>
          )}
        </nav>
        <h1 className="mb-6 font-heading text-3xl font-extrabold tracking-tight text-heading">{label}</h1>

        <div className="relative overflow-hidden rounded-3xl border border-border bg-card p-10 text-center">
          <div className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-primary/10 blur-2xl" />
          <div className="pointer-events-none absolute -bottom-24 -left-24 h-72 w-72 rounded-full bg-accent/20 blur-2xl" />
          <div className="relative mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-2xl bg-primary/12 text-primary">
            <Boxes className="h-8 w-8" />
          </div>
          <h2 className="relative mb-2 font-heading text-xl font-bold text-heading">This page is coming over from algo-admin</h2>
          <p className="relative mx-auto mb-6 max-w-md text-body">
            <span className="font-semibold text-heading">{section}</span> → <span className="font-semibold text-heading">{label}</span> will live
            here once it's moved, styled with the FinEdgeAlgo theme.
          </p>
          <code className="relative inline-flex items-center gap-2 rounded-full bg-surface-alt px-4 py-2 text-sm text-primary">
            {pathname}
            <ArrowRight className="h-4 w-4" />
          </code>
        </div>
      </div>
    </>
  );
}
