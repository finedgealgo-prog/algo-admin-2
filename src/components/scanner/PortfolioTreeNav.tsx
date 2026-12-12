// PortfolioTreeNav.tsx
// ────────────────────
// Left-hand folder tree on the Portfolio page: click a folder to list its strategies (its sub
// folders' included). "All Portfolios" is the default.
import { useMemo, useState } from "react";
import { ChevronRight, Layers } from "lucide-react";
import PortfolioIcon from "./PortfolioIcon";
import { TREE_BRANCH, groupByParent, type PortfolioNode } from "./portfolioTree";

type Props = {
  portfolios: PortfolioNode[];
  /** a portfolio id, or "all" */
  selected: string;
  onSelect: (id: string) => void;
};

export default function PortfolioTreeNav({ portfolios, selected, onSelect }: Props) {
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const children = useMemo(() => groupByParent(portfolios), [portfolios]);

  const toggle = (id: string) =>
    setCollapsed((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  const row = (active: boolean) =>
    `flex items-center gap-1 rounded-lg pr-2 transition ${active ? "bg-primary/12 text-primary" : "text-heading hover:bg-primary/[0.06]"}`;
  const label = (active: boolean) => `flex min-w-0 flex-1 items-center gap-2 py-2 text-left text-[13.5px] ${active ? "font-semibold" : "font-medium"}`;

  const branch = (parentId: string) =>
    (children.get(parentId) ?? []).map((node) => {
      const hasChildren = children.has(node.value);
      const open = !collapsed.has(node.value);
      const active = selected === node.value;
      return (
        <li key={node.value}>
          <div className={`${row(active)} pl-0.5`}>
            {hasChildren ? (
              <button type="button" onClick={() => toggle(node.value)} aria-expanded={open} aria-label={`${open ? "Collapse" : "Expand"} ${node.label}`} className="flex size-6 shrink-0 items-center justify-center rounded text-muted hover:text-primary">
                <ChevronRight className={`size-4 transition-transform ${open ? "rotate-90" : ""}`} aria-hidden="true" />
              </button>
            ) : (
              <span className="size-6 shrink-0" />
            )}
            <button type="button" aria-current={active ? "true" : undefined} onClick={() => onSelect(node.value)} className={label(active)} title={node.label}>
              <PortfolioIcon open={hasChildren && open} />
              <span className="truncate">{node.label}</span>
            </button>
          </div>
          {hasChildren && open ? <ul className={TREE_BRANCH}>{branch(node.value)}</ul> : null}
        </li>
      );
    });

  return (
    <nav aria-label="Portfolio tree" className="overflow-hidden rounded-[14px] border border-border bg-card shadow-theme-xs">
      <div className="border-b border-border bg-gradient-to-r from-primary/10 to-transparent px-4 py-3 text-[13px] font-bold uppercase tracking-[0.06em] text-heading">
        Portfolios
      </div>
      <ul className="max-h-[calc(100vh-180px)] overflow-auto p-2 [scrollbar-width:thin]">
        <li>
          <div className={`${row(selected === "all")} pl-2`}>
            <button type="button" aria-current={selected === "all" ? "true" : undefined} onClick={() => onSelect("all")} className={label(selected === "all")}>
              <Layers className="size-4 shrink-0 text-primary" aria-hidden="true" />
              <span className="truncate">All Portfolios</span>
            </button>
          </div>
        </li>
        {branch("")}
      </ul>
    </nav>
  );
}
