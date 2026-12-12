// PortfolioTreePicker.tsx
// ───────────────────────
// Choose where a strategy is saved: an existing portfolio at any level of the tree, or a new one
// (top level, or a sub portfolio under any node).
import { useMemo, useState } from "react";
import { Check, ChevronRight, Plus } from "lucide-react";
import PortfolioIcon from "./PortfolioIcon";
import { TREE_BRANCH, groupByParent, type PortfolioNode } from "./portfolioTree";

export const NEW_PORTFOLIO = "__new__";

type Props = {
  portfolios: PortfolioNode[];
  /** a portfolio id, or NEW_PORTFOLIO */
  selected: string;
  /** where the new portfolio goes ("" = top level) */
  newParentId: string;
  newName: string;
  onSelect: (id: string) => void;
  onCreateUnder: (parentId: string) => void;
  onNameChange: (name: string) => void;
  disabled?: boolean;
};

export default function PortfolioTreePicker({ portfolios, selected, newParentId, newName, onSelect, onCreateUnder, onNameChange, disabled }: Props) {
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const children = useMemo(() => groupByParent(portfolios), [portfolios]);
  const creating = selected === NEW_PORTFOLIO;

  const toggle = (id: string) =>
    setCollapsed((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  const createUnder = (parentId: string) => {
    setCollapsed((current) => new Set([...current].filter((id) => id !== parentId)));
    onCreateUnder(parentId);
  };

  const nameInput = (parentName: string) => (
    <div className="py-1 pl-1 pr-2">
      <input
        type="text"
        autoFocus
        value={newName}
        disabled={disabled}
        onChange={(e) => onNameChange(e.target.value)}
        aria-label={parentName ? `New sub portfolio under ${parentName}` : "New portfolio name"}
        placeholder={parentName ? `Sub portfolio name under ${parentName}` : "Enter portfolio name"}
        className="h-9 w-full rounded-lg border border-primary bg-card px-3 text-sm text-heading outline-none ring-4 ring-primary/15 placeholder:text-muted"
      />
    </div>
  );

  const branch = (parentId: string) =>
    (children.get(parentId) ?? []).map((node) => {
      const hasChildren = children.has(node.value);
      const open = !collapsed.has(node.value);
      const active = selected === node.value;
      const addingHere = creating && newParentId === node.value;
      return (
        <li key={node.value}>
          <div
            className={`group flex items-center gap-1 rounded-lg pl-0.5 pr-1.5 transition ${active ? "bg-primary/12" : "hover:bg-primary/[0.06]"}`}
          >
            {hasChildren ? (
              <button type="button" onClick={() => toggle(node.value)} aria-expanded={open} aria-label={`${open ? "Collapse" : "Expand"} ${node.label}`} className="flex size-6 shrink-0 items-center justify-center rounded text-muted hover:text-primary">
                <ChevronRight className={`size-4 transition-transform ${open ? "rotate-90" : ""}`} aria-hidden="true" />
              </button>
            ) : (
              <span className="size-6 shrink-0" />
            )}
            <button
              type="button"
              disabled={disabled}
              aria-pressed={active}
              onClick={() => onSelect(node.value)}
              className={`flex min-w-0 flex-1 items-center gap-2 py-2 text-left text-[13.5px] ${active ? "font-semibold text-primary" : "font-medium text-heading"}`}
            >
              <PortfolioIcon open={hasChildren && open} />
              <span className="truncate">{node.label}</span>
              {active ? <Check className="size-4 shrink-0" aria-hidden="true" /> : null}
            </button>
            <button
              type="button"
              disabled={disabled}
              onClick={() => createUnder(node.value)}
              title={`Add sub portfolio under ${node.label}`}
              className="inline-flex h-6 shrink-0 items-center gap-1 rounded-md border border-border bg-card px-1.5 text-[11px] font-semibold text-muted transition hover:border-primary hover:text-primary"
            >
              <Plus className="size-3" aria-hidden="true" /> Sub
            </button>
          </div>
          {(hasChildren && open) || addingHere ? (
            <ul className={TREE_BRANCH}>
              {addingHere ? <li>{nameInput(node.label)}</li> : null}
              {open ? branch(node.value) : null}
            </ul>
          ) : null}
        </li>
      );
    });

  return (
    <div className="overflow-hidden rounded-lg border border-border bg-card">
      <div className="max-h-[230px] overflow-auto p-1.5 [scrollbar-width:thin]">
        {portfolios.length ? <ul>{branch("")}</ul> : <p className="px-2 py-2 text-[12.5px] text-muted">No portfolios yet.</p>}
      </div>
      <div className="border-t border-border bg-surface/60 p-1.5">
        {creating && !newParentId ? (
          nameInput("")
        ) : (
          <button type="button" disabled={disabled} onClick={() => createUnder("")} className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-[13px] font-semibold text-primary transition hover:bg-primary/10">
            <Plus className="size-4" aria-hidden="true" /> New portfolio
          </button>
        )}
      </div>
    </div>
  );
}
