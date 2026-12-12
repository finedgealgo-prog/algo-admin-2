// appMenus.ts
// ───────────
// The logged-in user's menus from the database (app_menus, edited on Admin → Menu Management).
// GET /algo/menus/me returns the menus of the user's own tree — admin, sub-admin, user, or, for an
// investor, the tree of their plan (annual return / profit sharing). This turns that list into the
// nav items the top menu draws, applies each menu's conditions (scanner access flags), and gives
// the route guard the pages an investor may open.
// If the request fails, callers fall back to the built-in menus in layout/navItems.ts.
import { useEffect, useMemo, useState } from "react";
import {
  Activity, BarChart3, Bitcoin, Briefcase, Database, Layers, LayoutDashboard, LineChart, ListTree, PlugZap,
  ScanSearch, Search, Send, Sparkles, Tag, UserCheck, Users, Wallet, Zap,
} from "lucide-react";
import type { NavItem, SubItem } from "../layout/navItems";
import { authFetch, getAuthToken } from "./authGuard";
import { refreshScannerAccess, useScannerAccess } from "./scannerAccess";

const ALGO2 = ((import.meta.env.VITE_ALGO2_API_BASE_URL as string) || "http://localhost:8010").replace(/\/+$/, "");

export type MenuNode = {
  id: string; key: string; parent_key: string | null; type: "group" | "link"; label: string; path: string; icon: string;
  order: number; conditions: { source: string; key: string; equals: boolean }[]; route_patterns: string[]; open_in: string;
};

// icon names are stored as text in the database; unknown names fall back to a neutral icon
const ICONS: Record<string, NavItem["icon"]> = {
  Activity, BarChart3, Bitcoin, Briefcase, Database, Layers, LayoutDashboard, LineChart, ListTree, PlugZap,
  ScanSearch, Search, Send, Sparkles, Tag, UserCheck, Users, Wallet, Zap,
};

let cache: { token: string | null; nodes: MenuNode[]; landingKey: string } | null = null;
let inflight: Promise<MenuNode[] | null> | null = null;
const listeners = new Set<(n: MenuNode[] | null) => void>();

async function fetchMenus(): Promise<MenuNode[] | null> {
  if (inflight) return inflight;
  inflight = (async () => {
    try {
      const res = await authFetch(`${ALGO2}/algo/menus/me`);
      if (!res.ok) return null;
      const json = await res.json();
      const nodes = (json.menus ?? []) as MenuNode[];
      cache = { token: getAuthToken(), nodes, landingKey: String(json.landing_key ?? "") };
      return nodes;
    } catch {
      return null;
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

/** Call after the menus were edited so open pages pick the change up. */
export function reloadAppMenus() {
  cache = null;
  void fetchMenus().then((n) => listeners.forEach((fn) => fn(n)));
}

export function resetAppMenus() {
  cache = null;
}

// "/scanner/backtest/:strategyId" → matches any value in the :strategyId part
const toRegex = (pattern: string) =>
  new RegExp(`^${pattern.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/:[A-Za-z0-9_]+/g, "[^/]+")}/?$`);

const scannerOk = (n: MenuNode, flags: Record<string, unknown>) =>
  n.conditions.every((c) => (c.source === "scanner_access" ? Boolean(flags[c.key]) === c.equals : true));

/** The page to open right after login: the landing page set for the user's menu, else their first page. */
export async function resolveLandingPath(): Promise<string> {
  const nodes = cache && cache.token === getAuthToken() ? cache.nodes : await fetchMenus();
  if (!nodes || !cache) return "";
  const needsScanner = nodes.some((n) => n.conditions.some((c) => c.source === "scanner_access"));
  const flags = needsScanner ? ((await refreshScannerAccess()) ?? {}) as unknown as Record<string, unknown> : {};
  const live = nodes.filter((n) => scannerOk(n, flags));
  const landing = live.find((n) => n.key === cache!.landingKey && n.type === "link");
  if (landing) return landing.path;
  // first visible link in menu order: top-level menus first, then inside groups
  const tops = live.filter((n) => !n.parent_key);
  const firstOf = (n: MenuNode): string => {
    if (n.type === "link") return n.path;
    for (const c of live.filter((x) => x.parent_key === n.key)) { const p = firstOf(c); if (p) return p; }
    return "";
  };
  for (const t of tops) { const p = firstOf(t); if (p) return p; }
  return "";
}

export type AppMenus = {
  /** undefined while loading, null when the request failed (use the built-in menus) */
  items: NavItem[] | null | undefined;
  /** true when `path` is one of the visible menus or one of their dynamic URLs */
  allows: (path: string) => boolean;
  firstPath: string;
  /** [top menu name, menu name] of a page, as named in THIS user's own menu (null when it is not in it) */
  labelFor: (path: string) => [string, string] | null;
  /** still waiting for scanner access (menus with scanner conditions can't be decided yet) */
  pending: boolean;
};

export function useAppMenus(): AppMenus {
  const [nodes, setNodes] = useState<MenuNode[] | null | undefined>(cache && cache.token === getAuthToken() ? cache.nodes : undefined);
  useEffect(() => {
    const fn = (n: MenuNode[] | null) => setNodes(n);
    listeners.add(fn);
    if (!(cache && cache.token === getAuthToken())) void fetchMenus().then((n) => setNodes(n));
    else setNodes(cache.nodes);
    return () => { listeners.delete(fn); };
  }, []);

  const needsScanner = !!nodes?.some((n) => n.conditions.some((c) => c.source === "scanner_access"));
  const access = useScannerAccess(needsScanner);
  return useMemo<AppMenus>(() => {
    const none = { labelFor: (): null => null };
    if (nodes === undefined) return { ...none, items: undefined, allows: () => false, firstPath: "/", pending: true };
    if (nodes === null) return { ...none, items: null, allows: () => true, firstPath: "/", pending: false };
    if (needsScanner && access === undefined) return { ...none, items: undefined, allows: () => false, firstPath: "/", pending: true };
    const flags = (access ?? {}) as unknown as Record<string, unknown>;
    const live = nodes.filter((n) => scannerOk(n, flags));
    const kids = new Map<string, MenuNode[]>();
    for (const n of live) kids.set(n.parent_key ?? "", [...(kids.get(n.parent_key ?? "") ?? []), n]);

    const paths: string[] = [];
    const patterns: RegExp[] = [];
    const remember = (n: MenuNode) => {
      paths.push(n.path);
      n.route_patterns.forEach((p) => patterns.push(toRegex(p)));
    };
    // a group's submenus, flattened; a nested group becomes a heading with its own items under it
    const flatten = (parent: string, depth: number): SubItem[] => (kids.get(parent) ?? []).flatMap((n): SubItem[] => {
      if (n.type === "link") { remember(n); return [{ label: n.label, href: n.path, depth, newTab: n.open_in === "new_tab" }]; }
      const inner = flatten(n.key, depth + 1);
      return inner.length ? [{ label: n.label, href: "", heading: true, depth }, ...inner] : [];
    });
    const items: NavItem[] = [];
    for (const n of kids.get("") ?? []) {
      const icon = ICONS[n.icon] ?? Layers;
      if (n.type === "link") { remember(n); items.push({ id: n.key, label: n.label, icon, href: n.path }); continue; }
      const children = flatten(n.key, 0);
      if (children.some((c) => !c.heading)) items.push({ id: n.key, label: n.label, icon, children });
    }
    const first = items[0];
    const firstPath = first?.href ?? first?.children?.find((c) => !c.heading)?.href ?? "/";
    const byKey = new Map(live.map((n) => [n.key, n]));
    const labelFor = (path: string): [string, string] | null => {
      const n = live.find((x) => x.type === "link" && x.path === path) ?? live.find((x) => x.type === "link" && x.path && path.startsWith(`${x.path}/`));
      if (!n) return null;
      let top = n;
      while (top.parent_key && byKey.get(top.parent_key)) top = byKey.get(top.parent_key)!;
      return [top.label, n.label];
    };
    return {
      items,
      firstPath,
      labelFor,
      pending: false,
      allows: (path) => paths.some((p) => p && (path === p || path.startsWith(`${p}/`))) || patterns.some((r) => r.test(path)),
    };
  }, [nodes, access, needsScanner]);
}
