import { Link } from "react-router";
import { ChevronRight } from "lucide-react";

interface BreadcrumbProps {
  pageTitle: string;
  /** page controls shown on the same line, before the breadcrumb */
  children?: React.ReactNode;
}

// Same props as algo-admin's PageBreadCrumb, in the Nexora tokens (text-heading,
// text-muted, primary) so ported pages pick up light/dark from ThemeContext.
const PageBreadcrumb: React.FC<BreadcrumbProps> = ({ pageTitle, children }) => {
  return (
    <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
      <h2 className="font-heading text-xl font-bold text-heading">{pageTitle}</h2>
      {children ? <div className="ml-auto flex flex-wrap items-center gap-3">{children}</div> : null}
      <nav aria-label="Breadcrumb">
        <ol className="flex items-center gap-1.5 font-body text-sm">
          <li>
            <Link className="inline-flex items-center gap-1 text-muted transition-colors hover:text-primary" to="/">
              Home
              <ChevronRight className="size-4" aria-hidden="true" />
            </Link>
          </li>
          <li className="font-medium text-heading">{pageTitle}</li>
        </ol>
      </nav>
    </div>
  );
};

export default PageBreadcrumb;
