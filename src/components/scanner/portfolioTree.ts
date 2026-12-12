// portfolioTree.ts
// ────────────────
// Scanner portfolios form a tree: each one may sit under a parent (parentId "" = top level).

export type PortfolioNode = { value: string; label: string; parentId: string };

/** children by parent id; a node whose parent is missing from the list is shown at the top level */
export function groupByParent(nodes: PortfolioNode[]) {
  const known = new Set(nodes.map((n) => n.value));
  const map = new Map<string, PortfolioNode[]>();
  nodes.forEach((n) => {
    const parent = known.has(n.parentId) ? n.parentId : "";
    map.set(parent, [...(map.get(parent) ?? []), n]);
  });
  return map;
}

/** The tree in display order with each node's depth, for indented dropdowns. */
export function flattenTree(nodes: PortfolioNode[]) {
  const children = groupByParent(nodes);
  const out: Array<PortfolioNode & { depth: number }> = [];
  const walk = (parent: string, depth: number) =>
    (children.get(parent) ?? []).forEach((n) => {
      out.push({ ...n, depth });
      walk(n.value, depth + 1);
    });
  walk("", 0);
  return out;
}

/** Class for a nested <ul>: draws dotted ├ └ connector lines to each child row. */
export const TREE_BRANCH =
  "ml-3 [&>li]:relative [&>li]:pl-5 " +
  // vertical line, stopping at the last child's row
  "[&>li]:before:absolute [&>li]:before:left-0 [&>li]:before:top-0 [&>li]:before:h-full [&>li]:before:border-l-2 [&>li]:before:border-dotted [&>li]:before:border-muted/60 [&>li:last-child]:before:h-[19px] " +
  // horizontal stub into the row
  "[&>li]:after:absolute [&>li]:after:left-0 [&>li]:after:top-[18px] [&>li]:after:w-4 [&>li]:after:border-t-2 [&>li]:after:border-dotted [&>li]:after:border-muted/60";
