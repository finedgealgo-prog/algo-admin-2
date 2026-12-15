import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Sortable from "sortablejs";
import { Navigate } from "react-router";
import { Check, ChevronDown, ChevronRight, Copy, GripVertical, Home, Link2, Pencil, Plus, Search, Trash2, X } from "lucide-react";
import PageMeta from "../../components/common/PageMeta";
import { Modal } from "../../components/ui/modal";
import StatusToast, { type ToastMessage } from "../../components/common/StatusToast";
import { useAuth } from "../../context/AuthContext";
import { authFetch } from "../../utils/authGuard";
import { reloadAppMenus } from "../../utils/appMenus";

// Admin page: every menu the app shows, for every kind of login, stored in `app_menus`.
// Drag a row by its grip (SortableJS) to reorder it or move it into another group; a dashed skeleton shows
// where it will land and the rows slide out of the way. Dropping next to the main-menu rows makes it a main menu. Backend: algo-2_0 api/routers/app_menus.py (admin only).
const ALGO2 = ((import.meta.env.VITE_ALGO2_API_BASE_URL as string) || "http://localhost:8010").replace(/\/+$/, "");
const API = `${ALGO2}/algo/menus`;

const MAX_DEPTH = 4; // main menu + 3 levels of submenus (same limit as the API)
const ROLE_LABEL: Record<string, string> = {
  admin: "Admin", subadmin: "Sub-admin", user: "User",
  investor_annual_return: "Investor · Annual Return", investor_profit_sharing: "Investor · Profit Sharing",
};
// plain-language names for the access flags a menu can depend on (Investors → Scanner config)
const COND_LABEL: Record<string, string> = {
  menu_enabled: "finEdge Scanner access (Scanner config → the investor's Access switch)",
  eod_score_enabled: "EOD Score menu (Scanner config → Menus)",
  portfolio_menu_enabled: "Portfolio menu (Scanner config → Menus)",
};
const TABS = ["admin", "subadmin", "user", "investor"] as const;
const TAB_LABEL: Record<string, string> = { admin: "Admins", subadmin: "Sub-admins", user: "Users", investor: "Investors" };
// an investor login follows one plan (Investor History: annual income / profit sharing) and each plan has its own menu
const PLANS = [
  { role: "investor_annual_return", label: "Annual Return" },
  { role: "investor_profit_sharing", label: "Profit Sharing" },
] as const;
const TAB_HINT: Record<string, string> = {
  admin: "What an admin login sees",
  subadmin: "What a sub-admin login sees",
  user: "What a normal user login sees",
  investor_annual_return: "What an investor on the Annual Return plan sees",
  investor_profit_sharing: "What an investor on the Profit Sharing plan sees",
};

interface Condition { source: string; key: string; equals: boolean }
interface Menu {
  id: string; role: string; key: string; parent_key: string | null; type: "group" | "link"; label: string; path: string; icon: string;
  order: number; conditions: Condition[]; route_patterns: string[]; is_active: boolean; open_in: string;
}
interface Form {
  id?: string; type: "group" | "link"; parent_key: string | null; label: string; path: string; icon: string;
  role: string; route_patterns: string[]; conditions: Condition[]; open_in: string; is_active: boolean;
  existing?: boolean; // submenu form: pick a menu that already exists instead of typing a new one
}

async function readError(res: Response) {
  try { const b = await res.json(); return typeof b?.detail === "string" ? b.detail : `HTTP ${res.status}`; } catch { return `HTTP ${res.status}`; }
}

const inputCls = "mt-1.5 block h-10 w-full rounded-xl border border-border bg-surface-alt/50 px-3.5 text-sm text-heading transition focus:border-primary focus:bg-card focus:outline-none focus:ring-4 focus:ring-primary/15";

function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} onClick={() => onChange(!checked)}
      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition ${checked ? "bg-primary" : "bg-surface-alt ring-1 ring-inset ring-border"}`}>
      <span className={`inline-block size-5 rounded-full bg-white shadow transition ${checked ? "translate-x-[22px]" : "translate-x-0.5"}`} />
    </button>
  );
}

const emptyForm = (role: string, type: "group" | "link", parent_key: string | null): Form => ({
  type, parent_key, label: "", path: "", icon: "", role, route_patterns: [], conditions: [], open_in: "self", is_active: true,
});

/** One level of the menu tree. SortableJS handles the dragging (animated, with a skeleton where the row will land);
 *  dropping calls onMove with the row id, the new parent key ("" = main menu) and the new position. */
function SortableList({ parent, depth, onMove, children }: {
  parent: string; depth: number; children: ReactNode;
  onMove: (id: string, parentKey: string | null, index: number) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const move = useRef(onMove);
  move.current = onMove;
  useEffect(() => {
    if (!ref.current) return;
    const sortable = Sortable.create(ref.current, {
      group: {
        name: "menus",
        pull: true,
        // not into itself, and not deeper than MAX_DEPTH (the row carries its own subtree height)
        put: (to, _from, dragEl) => !dragEl.contains(to.el) && Number(to.el.dataset.depth) + Number(dragEl.dataset.height) <= MAX_DEPTH,
      },
      draggable: ".menu-item",
      handle: ".menu-handle",
      animation: 220,
      easing: "cubic-bezier(0.22, 1, 0.36, 1)",
      ghostClass: "menu-ghost",
      dragClass: "menu-drag",
      forceFallback: true,
      fallbackOnBody: true,
      fallbackTolerance: 3,
      swapThreshold: 0.6,
      invertSwap: true,
      invertedSwapThreshold: 0.4,
      emptyInsertThreshold: 24,
      onEnd: (evt) => {
        const item = evt.item;
        const from = evt.from;
        const sameSpot = evt.from === evt.to && evt.oldIndex === evt.newIndex;
        // hand the DOM back to React: put the row where it was, then let the state update move it
        item.parentElement?.removeChild(item);
        from.insertBefore(item, from.children[evt.oldIndex ?? 0] ?? null);
        if (!sameSpot) move.current(item.dataset.id ?? "", evt.to.dataset.parent || null, evt.newIndex ?? 0);
      },
    });
    return () => sortable.destroy();
  }, []);
  return <div ref={ref} data-parent={parent} data-depth={depth} className="menu-list">{children}</div>;
}

export default function MenuManagement() {
  const { user } = useAuth();
  const [menus, setMenus] = useState<Menu[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState<ToastMessage | null>(null);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [tab, setTab] = useState<string>("admin");
  const [plan, setPlan] = useState<string>(PLANS[0].role);
  const role = tab === "investor" ? plan : tab; // the menu being edited
  const [form, setForm] = useState<Form | null>(null);
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);
  const [existingQuery, setExistingQuery] = useState("");
  const [confirmDelete, setConfirmDelete] = useState<Menu | null>(null);
  const [landing, setLanding] = useState<Record<string, string>>({}); // role → key of the page it lands on after login
  const [copyFor, setCopyFor] = useState<Menu | null>(null);
  const [copyRoles, setCopyRoles] = useState<string[]>([]);
  const [copying, setCopying] = useState(false);
  // "Add existing menu": pick menus that other roles already have and bring them into this tab
  const [importOpen, setImportOpen] = useState(false);
  const [importFrom, setImportFrom] = useState("");
  const [importSel, setImportSel] = useState<Set<string>>(new Set());
  const [importing, setImporting] = useState(false);
  const busy = useRef(false);

  const toast = (variant: ToastMessage["variant"], message: string) => setNotice({ id: Date.now(), variant, message });

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await authFetch(`${API}/admin`);
      if (!res.ok) throw new Error(await readError(res));
      const json = await res.json();
      setMenus((json.menus ?? []) as Menu[]);
      setLanding((json.landing ?? {}) as Record<string, string>);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const mine = useMemo(() => menus.filter((m) => m.role === role), [menus, role]);
  const roleCounts = useMemo(() => Object.fromEntries(menus.reduce((m, x) => m.set(x.role, (m.get(x.role) ?? 0) + 1), new Map<string, number>())), [menus]);
  const counts: Record<string, number> = {
    admin: roleCounts.admin ?? 0, subadmin: roleCounts.subadmin ?? 0, user: roleCounts.user ?? 0,
    investor: PLANS.reduce((n, p) => n + (roleCounts[p.role] ?? 0), 0),
  };
  const tops = useMemo(() => mine.filter((m) => !m.parent_key).sort((a, b) => a.order - b.order), [mine]);
  const kids = useMemo(() => {
    const map = new Map<string, Menu[]>();
    for (const m of mine) if (m.parent_key) map.set(m.parent_key, [...(map.get(m.parent_key) ?? []), m]);
    map.forEach((list) => list.sort((a, b) => a.order - b.order));
    return map;
  }, [mine]);
  const byId = useMemo(() => new Map(menus.map((m) => [m.id, m])), [menus]);
  const byKey = useMemo(() => new Map(menus.map((m) => [m.key, m])), [menus]);

  // every link any login already has, for the submenu form's "Existing menu" search
  const existingLinks = useMemo(() => {
    const byPath = new Map<string, { menu: Menu; roles: string[] }>();
    for (const m of menus) {
      if (m.type !== "link" || !m.path) continue;
      const hit = byPath.get(m.path);
      if (hit) { if (!hit.roles.includes(m.role)) hit.roles.push(m.role); } else byPath.set(m.path, { menu: m, roles: [m.role] });
    }
    return [...byPath.values()].sort((a, b) => a.menu.label.localeCompare(b.menu.label));
  }, [menus]);

  if (user && !user.is_admin) return <Navigate to="/dashboard" replace />;

  // ── drag & drop (SortableJS tells us where the row landed) ─────────────────────────────────
  const heightOf = (m: Menu): number => 1 + Math.max(0, ...(kids.get(m.key) ?? []).map(heightOf));
  const countBelow = (m: Menu): number => (kids.get(m.key) ?? []).reduce((n, c) => n + 1 + countBelow(c), 0);

  const moveMenu = async (id: string, parentKey: string | null, index: number) => {
    const dragged = byId.get(id);
    if (!dragged || busy.current) return;
    const siblings = (parentKey ? kids.get(parentKey) ?? [] : tops).filter((x) => x.id !== id);
    siblings.splice(index, 0, dragged);
    const changes = siblings.map((m, i) => ({ id: m.id, parent_key: parentKey, order: (i + 1) * 10 }))
      .filter((c) => { const o = byId.get(c.id)!; return o.parent_key !== c.parent_key || o.order !== c.order; });
    if (!changes.length) return;
    const before = menus;
    setMenus((cur) => cur.map((m) => { const c = changes.find((x) => x.id === m.id); return c ? { ...m, parent_key: c.parent_key, order: c.order } : m; }));
    busy.current = true;
    try {
      const res = await authFetch(`${API}/reorder`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ items: changes }) });
      if (!res.ok) throw new Error(await readError(res));
      toast("success", "Menu order saved.");
      reloadAppMenus();
    } catch (e) {
      setMenus(before);
      toast("error", e instanceof Error ? e.message : String(e));
    } finally {
      busy.current = false;
    }
  };

  // ── edit / create / delete / toggle ────────────────────────────────────────────────────────
  const patch = async (m: Menu, body: Record<string, unknown>) => {
    const res = await authFetch(`${API}/${m.id}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    if (!res.ok) throw new Error(await readError(res));
    const updated = (await res.json()) as Menu;
    setMenus((cur) => cur.map((x) => (x.id === m.id ? updated : x)));
  };

  const toggleActive = async (m: Menu, v: boolean) => {
    setMenus((cur) => cur.map((x) => (x.id === m.id ? { ...x, is_active: v } : x)));
    try { await patch(m, { is_active: v }); reloadAppMenus(); } catch (e) {
      setMenus((cur) => cur.map((x) => (x.id === m.id ? { ...x, is_active: !v } : x)));
      toast("error", e instanceof Error ? e.message : String(e));
    }
  };

  const setLandingPage = async (m: Menu) => {
    const next = landing[m.role] === m.key ? "" : m.key;
    try {
      const res = await authFetch(`${API}/landing`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ role: m.role, key: next || null }) });
      if (!res.ok) throw new Error(await readError(res));
      setLanding((cur) => ({ ...cur, [m.role]: next }));
      reloadAppMenus();
      toast("success", next ? `${m.label} is now the landing page.` : "Landing page cleared — the first menu opens after login.");
    } catch (e) {
      toast("error", e instanceof Error ? e.message : String(e));
    }
  };

  const copyMenu = async () => {
    if (!copyFor || !copyRoles.length) return;
    setCopying(true);
    try {
      const res = await authFetch(`${API}/${copyFor.id}/copy`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ roles: copyRoles }) });
      if (!res.ok) throw new Error(await readError(res));
      const out = (await res.json()).copied as Record<string, { added: number; skipped: number }>;
      const added = Object.values(out).reduce((n, c) => n + c.added, 0);
      const skipped = Object.values(out).reduce((n, c) => n + c.skipped, 0);
      toast(added ? "success" : "info", added ? `Added ${added} menu${added === 1 ? "" : "s"}${skipped ? `, ${skipped} already there` : ""}.` : "Nothing added — they already have it.");
      setCopyFor(null);
      await load();
      reloadAppMenus();
    } catch (e) {
      toast("error", e instanceof Error ? e.message : String(e));
    } finally {
      setCopying(false);
    }
  };

  const openImport = () => {
    const first = Object.keys(ROLE_LABEL).find((r) => r !== role) ?? "";
    setImportFrom(first);
    setImportSel(new Set());
    setImportOpen(true);
  };

  const sourceKids = (parent: string | null) => menus.filter((m) => m.role === importFrom && (m.parent_key ?? null) === parent).sort((a, b) => a.order - b.order);
  const minePaths = new Set(mine.filter((m) => m.type === "link").map((m) => m.path));
  const mineGroups = new Set(mine.filter((m) => m.type === "group").map((m) => m.label.toLowerCase()));
  // a picked group brings everything under it, so those rows show as ticked and locked
  const coveredByPick = (m: Menu): boolean => {
    for (let k = m.parent_key; k; ) {
      const p = byKey.get(k);
      if (!p) return false;
      if (importSel.has(p.id)) return true;
      k = p.parent_key;
    }
    return false;
  };

  const runImport = async () => {
    if (!importSel.size) return;
    setImporting(true);
    try {
      const res = await authFetch(`${API}/import`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ role, ids: [...importSel] }) });
      if (!res.ok) throw new Error(await readError(res));
      const c = (await res.json()).copied as { added: number; skipped: number };
      toast(c.added ? "success" : "info", c.added ? `Added ${c.added} menu${c.added === 1 ? "" : "s"}${c.skipped ? `, ${c.skipped} already there` : ""}.` : "Nothing added — they are already here.");
      setImportOpen(false);
      await load();
      reloadAppMenus();
    } catch (e) {
      toast("error", e instanceof Error ? e.message : String(e));
    } finally {
      setImporting(false);
    }
  };

  const openEdit = (m: Menu) => {
    setFormError("");
    setForm({ id: m.id, type: m.type, parent_key: m.parent_key, label: m.label, path: m.path, icon: m.icon,
      role: m.role, route_patterns: m.route_patterns, conditions: m.conditions.map((c) => ({ ...c })), open_in: m.open_in, is_active: m.is_active });
  };

  const save = async () => {
    if (!form) return;
    setSaving(true);
    setFormError("");
    try {
      const body = {
        label: form.label.trim(), conditions: form.conditions.filter((c) => c.key.trim()), open_in: form.open_in, is_active: form.is_active,
        ...(form.type === "link" ? { path: form.path.trim(), route_patterns: form.route_patterns.map((p) => p.trim()).filter(Boolean) } : {}),
        ...(!form.parent_key ? { icon: form.icon.trim() } : {}),
      };
      if (form.id) {
        const m = byId.get(form.id)!;
        await patch(m, body);
        toast("success", "Menu updated.");
        reloadAppMenus();
      } else {
        const res = await authFetch(API, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...body, role: form.role, type: form.type, parent_key: form.parent_key }) });
        if (!res.ok) throw new Error(await readError(res));
        await load();
        toast("success", "Menu added.");
        reloadAppMenus();
      }
      setForm(null);
    } catch (e) {
      setFormError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  // submenu form → "Existing menu": one click adds a link another login already has
  const addExisting = async (src: Menu) => {
    if (!form || !form.parent_key) return;
    setSaving(true);
    setFormError("");
    try {
      const body = {
        label: src.label, path: src.path, route_patterns: src.route_patterns ?? [], conditions: src.conditions ?? [],
        open_in: src.open_in, is_active: true, role: form.role, type: "link", parent_key: form.parent_key,
      };
      const res = await authFetch(API, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      if (!res.ok) throw new Error(await readError(res));
      await load();
      toast("success", `“${src.label}” added.`);
      reloadAppMenus();
      setForm(null);
    } catch (e) {
      setFormError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!confirmDelete) return;
    try {
      const res = await authFetch(`${API}/${confirmDelete.id}`, { method: "DELETE" });
      if (!res.ok) throw new Error(await readError(res));
      toast("success", "Menu deleted.");
      reloadAppMenus();
      await load();
    } catch (e) {
      toast("error", e instanceof Error ? e.message : String(e));
    }
    setConfirmDelete(null);
  };

  const row = (m: Menu, depth: number): ReactNode => {
    const children = kids.get(m.key) ?? [];
    const isOpen = !collapsed.has(m.key);
    const dim = !m.is_active;
    return (
      <div key={m.id} data-id={m.id} data-height={heightOf(m)} className="menu-item">
        <div
          className={`flex items-center gap-3 border-b border-border/70 px-3 py-2.5 transition-colors ${m.type === "group" ? "bg-surface-alt/60" : "bg-card"} hover:bg-surface-alt/70`}
        >
          <span className="menu-handle cursor-grab touch-none text-muted active:cursor-grabbing" title="Drag to move"><GripVertical className="size-4" aria-hidden="true" /></span>
          {m.type === "group" ? (
            <button type="button" onClick={() => setCollapsed((s) => { const n = new Set(s); if (n.has(m.key)) n.delete(m.key); else n.add(m.key); return n; })}
              className="text-muted hover:text-heading" aria-label={isOpen ? "Collapse" : "Expand"}>
              {isOpen ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
            </button>
          ) : <span className="size-4" />}
          <div className={`min-w-0 flex-1 ${dim ? "opacity-50" : ""}`}>
            <div className="flex flex-wrap items-center gap-2">
              <span className={`truncate text-[13.5px] ${m.type === "group" ? "font-heading font-bold" : "font-semibold"} text-heading`}>{m.label}</span>
              {m.type === "group" ? <span className="rounded bg-primary/10 px-1.5 py-px text-[10.5px] font-bold uppercase text-primary">{children.length} submenu{children.length === 1 ? "" : "s"}</span> : null}
              {landing[m.role] === m.key ? <span className="inline-flex items-center gap-1 rounded bg-emerald-500/10 px-1.5 py-px text-[10.5px] font-bold uppercase text-emerald-600 dark:text-emerald-400"><Home className="size-3" aria-hidden="true" />Landing page</span> : null}
              {m.route_patterns.length ? <span className="inline-flex items-center gap-1 rounded bg-surface-alt px-1.5 py-px text-[10.5px] font-semibold text-body" title={m.route_patterns.join("\n")}><Link2 className="size-3" aria-hidden="true" />{m.route_patterns.length} dynamic</span> : null}
              {m.conditions.length ? <span className="rounded bg-amber-500/10 px-1.5 py-px text-[10.5px] font-semibold text-amber-600 dark:text-amber-400" title={m.conditions.map((c) => `Shown only when ${COND_LABEL[c.key] ?? c.key} is ${c.equals ? "on" : "off"} for that login`).join("\n")}>conditional</span> : null}
            </div>
            <div className="truncate font-mono text-[11.5px] text-muted">{m.type === "link" ? m.path : m.icon ? `icon: ${m.icon}` : "group"}</div>
          </div>
          <span className="flex shrink-0 items-center gap-2.5">
            {m.type === "group" ? (
              <button type="button" onClick={() => { setFormError(""); setForm(emptyForm(m.role, "link", m.key)); }} title="Add submenu"
                className="inline-flex h-8 items-center gap-1 rounded-lg border border-border px-2.5 text-[12px] font-semibold text-body transition hover:border-primary hover:text-primary">
                <Plus className="size-3.5" aria-hidden="true" /> Sub
              </button>
            ) : null}
            <span className="flex items-center gap-1.5" title={m.is_active ? "Active" : "Inactive"}>
              <Switch label={`${m.label} active`} checked={m.is_active} onChange={(v) => toggleActive(m, v)} />
            </span>
            {m.type === "link" ? (
              <button type="button" onClick={() => setLandingPage(m)} title={landing[m.role] === m.key ? "Landing page — click to clear" : "Make this the landing page after login"}
                className={`flex size-8 items-center justify-center rounded-lg border transition ${landing[m.role] === m.key ? "border-emerald-500 bg-emerald-500/10 text-emerald-600" : "border-border text-body hover:border-emerald-500 hover:text-emerald-600"}`}><Home className="size-3.5" aria-hidden="true" /></button>
            ) : null}
            <button type="button" onClick={() => { setCopyRoles([]); setCopyFor(m); }} title="Copy to other users" className="flex size-8 items-center justify-center rounded-lg border border-border text-body transition hover:border-primary hover:text-primary"><Copy className="size-3.5" aria-hidden="true" /></button>
            <button type="button" onClick={() => openEdit(m)} title="Edit" className="flex size-8 items-center justify-center rounded-lg border border-border text-body transition hover:border-primary hover:text-primary"><Pencil className="size-3.5" aria-hidden="true" /></button>
            <button type="button" onClick={() => setConfirmDelete(m)} title="Delete" className="flex size-8 items-center justify-center rounded-lg border border-border text-body transition hover:border-red-500 hover:text-red-500"><Trash2 className="size-3.5" aria-hidden="true" /></button>
          </span>
        </div>
        {m.type === "group" && isOpen ? (
          <div className="ml-7 border-l-2 border-primary/20">
            <SortableList parent={m.key} depth={depth + 1} onMove={moveMenu}>
              {children.map((c) => row(c, depth + 1))}
            </SortableList>
          </div>
        ) : null}
      </div>
    );
  };

  const f = form;
  const patterns = f?.route_patterns ?? [];

  return (
    <>
      <PageMeta title="Menu Management | FinEdgeAlgo" description="Menus shown to each kind of login" />
      <StatusToast toast={notice} onClose={() => setNotice(null)} />
      <div className="mx-auto w-full max-w-6xl space-y-5 font-body">
        <div className="nx-fade-up flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="font-heading text-2xl font-extrabold tracking-tight text-heading">Menu Management</h1>
            <p className="text-[13px] text-muted">Each tab is a separate menu for that kind of login. Drag a row to reorder it or move it into another menu — saved as you drop.</p>
          </div>
          <span className="flex flex-wrap items-center gap-2">
            <button type="button" className="nx-btn nx-btn-outline h-10 px-5 text-[13px]" onClick={openImport} title="Bring in a menu that another login already has">+ Add existing menu</button>
            <button type="button" className="nx-btn nx-btn-primary h-10 px-5 text-[13px]" onClick={() => { setFormError(""); setForm(emptyForm(role, "group", null)); }}>+ Add new menu</button>
          </span>
        </div>

        <div className="inline-flex rounded-lg border border-border bg-surface p-0.5" role="tablist" aria-label="Menu for">
          {TABS.map((r) => (
            <button key={r} type="button" role="tab" aria-selected={tab === r} onClick={() => { setTab(r); setCollapsed(new Set()); }}
              className={`inline-flex items-center gap-2 rounded-md px-4 py-1.5 text-[13px] font-semibold transition ${tab === r ? "bg-primary text-white shadow-[0_6px_14px_-8px_rgb(var(--nx-primary-rgb)/0.9)]" : "text-muted hover:text-heading"}`}>
              {TAB_LABEL[r]}
              <span className={`rounded-full px-1.5 text-[11px] ${tab === r ? "bg-white/20" : "bg-surface-alt"}`}>{counts[r] ?? 0}</span>
            </button>
          ))}
        </div>
        {tab === "investor" && (
          <div className="inline-flex rounded-lg border border-primary/30 bg-primary/5 p-0.5" role="tablist" aria-label="Investor plan">
            {PLANS.map((p) => (
              <button key={p.role} type="button" role="tab" aria-selected={plan === p.role} onClick={() => { setPlan(p.role); setCollapsed(new Set()); }}
                className={`inline-flex items-center gap-2 rounded-md px-4 py-1.5 text-[13px] font-semibold transition ${plan === p.role ? "bg-card text-primary shadow-sm ring-1 ring-primary/40" : "text-muted hover:text-heading"}`}>
                {p.label}
                <span className={`rounded-full px-1.5 text-[11px] ${plan === p.role ? "bg-primary/10" : "bg-surface-alt"}`}>{roleCounts[p.role] ?? 0}</span>
              </button>
            ))}
          </div>
        )}
        <p className="-mt-2 text-[12.5px] text-muted">{TAB_HINT[role]}. Changes here do not affect the other tabs.</p>
        <p className="-mt-3 flex items-center gap-1.5 text-[12.5px] text-muted">
          <Home className="size-3.5 text-emerald-600" aria-hidden="true" /> Landing page after login:{" "}
          {landing[role] && byKey.get(landing[role])
            ? <b className="text-heading">{byKey.get(landing[role])!.label} <span className="font-mono font-normal text-muted">{byKey.get(landing[role])!.path}</span></b>
            : <span>the first menu (use the <Home className="inline size-3" aria-hidden="true" /> button on a menu to pick one)</span>}
        </p>

        {error && <div className="rounded-xl bg-red-500/10 px-4 py-2.5 text-[13px] text-red-500">{error}</div>}

        <div className="nx-fade-up overflow-hidden rounded-xl border border-border bg-card shadow-[0_1px_2px_rgba(16,24,40,0.05)]">
          {loading ? <p className="py-10 text-center text-[13px] text-muted">Loading…</p> : (
            <>
              <SortableList key={role} parent="" depth={0} onMove={moveMenu}>
                {tops.map((m) => row(m, 0))}
              </SortableList>
              <div className="py-3 text-center text-[12px] text-muted">{mine.length} menus</div>
            </>
          )}
        </div>
      </div>

      {/* add / edit */}
      <Modal isOpen={!!f} onClose={() => !saving && setForm(null)} className="m-4 max-w-[560px]"
        closeButtonClassName="-right-3! -top-3! sm:-right-3.5! sm:-top-3.5! flex h-10 w-10 items-center justify-center rounded-full border border-border bg-card text-heading shadow-[0_10px_24px_-8px_rgba(1,19,22,0.45)] transition-all duration-300 hover:rotate-90 hover:border-primary hover:bg-primary hover:text-white">
        {f && (
          <div>
            <div className="relative overflow-hidden rounded-t-3xl border-b border-border px-6 pb-4 pt-5">
              <span aria-hidden className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-primary via-[#4cc3d6] to-accent" />
              <div className="text-[10.5px] font-bold uppercase tracking-[0.14em] text-primary">{ROLE_LABEL[f.role]} · {f.parent_key ? "Submenu" : "Main menu"}</div>
              <h2 className="font-heading text-[17px] font-bold text-heading">{f.id ? `Edit ${f.label || "menu"}` : f.parent_key ? "Add submenu" : "Add menu"}</h2>
            </div>
            <div className="grid max-h-[62vh] gap-4 overflow-y-auto px-6 py-5">
              {!f.id && (
                <div className={`grid gap-2 ${f.parent_key ? "grid-cols-3" : "grid-cols-2"}`}>
                  {([["group", "Menu with submenus", "A heading that opens a list"], ["link", "Single link", "Opens one page directly"]] as const).map(([v, t, h]) => (
                    <button key={v} type="button" onClick={() => setForm({ ...f, type: v, existing: false })}
                      className={`rounded-xl border px-3 py-2 text-left transition ${!f.existing && f.type === v ? "border-primary bg-primary/10" : "border-border hover:border-primary/50"}`}>
                      <span className="block text-[13px] font-semibold text-heading">{t}</span>
                      <span className="block text-[11.5px] text-muted">{h}</span>
                    </button>
                  ))}
                  {f.parent_key && (
                    <button type="button" onClick={() => { setExistingQuery(""); setForm({ ...f, type: "link", existing: true }); }}
                      className={`rounded-xl border px-3 py-2 text-left transition ${f.existing ? "border-primary bg-primary/10" : "border-border hover:border-primary/50"}`}>
                      <span className="block text-[13px] font-semibold text-heading">Existing menu</span>
                      <span className="block text-[11.5px] text-muted">Search and add one that is already made</span>
                    </button>
                  )}
                </div>
              )}
              {f.existing && (
                <div>
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
                    <input autoFocus className="block h-10 w-full rounded-xl border border-border bg-surface-alt/50 pl-9 pr-3.5 text-sm text-heading transition focus:border-primary focus:bg-card focus:outline-none focus:ring-4 focus:ring-primary/15"
                      value={existingQuery} onChange={(e) => setExistingQuery(e.target.value)} placeholder="Search menu name or URL…" />
                  </div>
                  <div className="mt-2 max-h-[34vh] overflow-y-auto rounded-xl border border-border">
                    {(() => {
                      const q = existingQuery.trim().toLowerCase();
                      const list = existingLinks.filter(({ menu, roles }) => !q || `${menu.label} ${menu.path} ${roles.map((r) => ROLE_LABEL[r]).join(" ")}`.toLowerCase().includes(q));
                      if (!list.length) return <p className="py-6 text-center text-[13px] text-muted">No menu found.</p>;
                      return list.map(({ menu, roles }) => {
                        const have = minePaths.has(menu.path);
                        return (
                          <button key={menu.path} type="button" disabled={have || saving} onClick={() => void addExisting(menu)}
                            className={`flex w-full items-center gap-3 border-b border-border px-3.5 py-2.5 text-left last:border-b-0 ${have ? "opacity-55" : "hover:bg-surface-alt"}`}>
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-[13px] font-semibold text-heading">{menu.label}</span>
                              <span className="block truncate font-mono text-[11px] text-muted">{menu.path}</span>
                            </span>
                            <span className="hidden shrink-0 text-[10.5px] text-muted sm:block">{roles.map((r) => ROLE_LABEL[r]).join(", ")}</span>
                            {have ? <span className="rounded bg-surface-alt px-1.5 py-px text-[10.5px] font-semibold text-muted">already here</span> : <Plus className="size-4 shrink-0 text-primary" />}
                          </button>
                        );
                      });
                    })()}
                  </div>
                  <p className="mt-1.5 text-[12px] text-muted">Click a menu to add it under this heading. Menus already in this login's list are greyed out.</p>
                </div>
              )}
              <div className={f.existing ? "hidden" : "grid gap-4"}>
              <label className="text-[12px] font-semibold text-heading">Menu name
                <input className={inputCls} value={f.label} onChange={(e) => setForm({ ...f, label: e.target.value })} placeholder="e.g. EOD Score" />
              </label>
              {f.type === "link" && (
                <label className="text-[12px] font-semibold text-heading">URL <span className="font-normal text-muted">(the page this menu opens)</span>
                  <input className={`${inputCls} font-mono`} value={f.path} onChange={(e) => setForm({ ...f, path: e.target.value })} placeholder="/scanner/eod-score" />
                </label>
              )}
              {!f.parent_key && (
                <label className="text-[12px] font-semibold text-heading">Icon <span className="font-normal text-muted">(lucide icon name)</span>
                  <input className={inputCls} value={f.icon} onChange={(e) => setForm({ ...f, icon: e.target.value })} placeholder="ScanSearch" />
                </label>
              )}

              {f.type === "link" && (
                <div className="rounded-xl border border-border p-3.5">
                  <div className="mb-1 text-[10.5px] font-bold uppercase tracking-[0.14em] text-primary">Dynamic URLs</div>
                  <p className="mb-2.5 text-[12px] text-muted">Other pages that belong to this menu, where part of the URL changes. Write the changing part as <code className="rounded bg-surface-alt px-1">:name</code> — e.g. <code className="rounded bg-surface-alt px-1">/scanner/portfolio/detailPortfolio/:strategyId</code>. The menu stays highlighted on them.</p>
                  <div className="grid gap-2">
                    {patterns.map((p, i) => (
                      <div key={i} className="flex items-center gap-2">
                        <input className={`${inputCls} mt-0 font-mono`} value={p} placeholder="/path/:id"
                          onChange={(e) => setForm({ ...f, route_patterns: patterns.map((x, j) => (j === i ? e.target.value : x)) })} />
                        <button type="button" aria-label="Remove" onClick={() => setForm({ ...f, route_patterns: patterns.filter((_, j) => j !== i) })}
                          className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-border text-muted hover:border-red-500 hover:text-red-500"><X className="size-4" /></button>
                      </div>
                    ))}
                    <button type="button" onClick={() => setForm({ ...f, route_patterns: [...patterns, ""] })}
                      className="inline-flex h-9 w-fit items-center gap-1.5 rounded-lg border border-dashed border-border px-3 text-[12px] font-semibold text-body hover:border-primary hover:text-primary"><Plus className="size-3.5" /> Add dynamic URL</button>
                  </div>
                </div>
              )}

              <details className="rounded-xl border border-border p-3.5" open={f.conditions.length > 0}>
                <summary className="cursor-pointer text-[10.5px] font-bold uppercase tracking-[0.14em] text-primary">Show only when… ({f.conditions.length})</summary>
                <p className="my-2 text-[12px] text-muted">Extra rules for this menu, e.g. show <b>EOD Score</b> only when <code className="rounded bg-surface-alt px-1">eod_score_enabled</code> is on. All rules must pass.</p>
                <div className="grid gap-2">
                  {f.conditions.map((c, i) => (
                    <div key={i} className="grid gap-2 rounded-lg bg-surface-alt/50 p-2.5">
                      <div className="flex items-center gap-2">
                        <input className={`${inputCls} mt-0`} value={c.key} placeholder="scanner access flag, e.g. eod_score_enabled"
                          onChange={(e) => setForm({ ...f, conditions: f.conditions.map((x, j) => (j === i ? { ...x, key: e.target.value } : x)) })} />
                        <select className={`${inputCls} mt-0 w-28`} value={String(c.equals)}
                          onChange={(e) => setForm({ ...f, conditions: f.conditions.map((x, j) => (j === i ? { ...x, equals: e.target.value === "true" } : x)) })}>
                          <option value="true">is on</option><option value="false">is off</option>
                        </select>
                        <button type="button" aria-label="Remove rule" onClick={() => setForm({ ...f, conditions: f.conditions.filter((_, j) => j !== i) })}
                          className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-border text-muted hover:border-red-500 hover:text-red-500"><X className="size-4" /></button>
                      </div>
                    </div>
                  ))}
                  <button type="button" onClick={() => setForm({ ...f, conditions: [...f.conditions, { source: "scanner_access", key: "", equals: true }] })}
                    className="inline-flex h-9 w-fit items-center gap-1.5 rounded-lg border border-dashed border-border px-3 text-[12px] font-semibold text-body hover:border-primary hover:text-primary"><Plus className="size-3.5" /> Add rule</button>
                </div>
              </details>

              <div className="grid grid-cols-2 gap-3">
                <label className="text-[12px] font-semibold text-heading">Opens in
                  <select className={inputCls} value={f.open_in} onChange={(e) => setForm({ ...f, open_in: e.target.value })}>
                    <option value="self">Same tab</option><option value="new_tab">New tab</option>
                  </select>
                </label>
                <div className="flex items-end justify-between rounded-xl border border-border px-3.5 py-2.5">
                  <span className="text-[13px] font-semibold text-heading">Active</span>
                  <Switch label="Active" checked={f.is_active} onChange={(v) => setForm({ ...f, is_active: v })} />
                </div>
              </div>
              </div>
              {formError && <p className="rounded-xl bg-red-500/10 px-3 py-2 text-[13px] text-red-500">{formError}</p>}
            </div>
            <div className="flex justify-end gap-2 rounded-b-3xl border-t border-border bg-surface-alt/40 px-6 py-4">
              <button type="button" className="nx-btn nx-btn-outline h-10 px-5 text-[13px]" onClick={() => setForm(null)} disabled={saving}>Cancel</button>
              <button type="button" className="nx-btn nx-btn-primary h-10 px-6 text-[13px]" onClick={save}
                disabled={saving || !!f.existing || !f.label.trim() || (f.type === "link" && !f.path.trim())}>{saving ? "Saving…" : f.id ? "Save" : "Add"}</button>
            </div>
          </div>
        )}
      </Modal>

      {/* add existing menus from other roles */}
      <Modal isOpen={importOpen} onClose={() => !importing && setImportOpen(false)} className="m-4 max-w-[560px]">
        <div>
          <div className="border-b border-border px-6 pb-4 pt-5">
            <div className="text-[10.5px] font-bold uppercase tracking-[0.14em] text-primary">Add to {ROLE_LABEL[role]}</div>
            <h2 className="font-heading text-[17px] font-bold text-heading">Add an existing menu</h2>
            <p className="mt-1 text-[12.5px] text-muted">Pick menus another login already has — no need to create them again. Ticking a menu with submenus brings all of them.</p>
          </div>
          <div className="px-6 pt-4">
            <div className="flex flex-wrap gap-1.5">
              {Object.keys(ROLE_LABEL).filter((r) => r !== role).map((r) => (
                <button key={r} type="button" onClick={() => setImportFrom(r)}
                  className={`rounded-full border px-3 py-1 text-[12px] font-semibold transition ${importFrom === r ? "border-primary bg-primary text-white" : "border-border text-body hover:border-primary/50"}`}>{ROLE_LABEL[r]}</button>
              ))}
            </div>
          </div>
          <div className="max-h-[48vh] overflow-y-auto px-6 py-3">
            {(() => {
              const line = (m: Menu, depth: number): ReactNode => {
                const locked = coveredByPick(m);
                const have = m.type === "link" ? minePaths.has(m.path) : mineGroups.has(m.label.toLowerCase());
                const on = importSel.has(m.id) || locked;
                const disabled = locked || (m.type === "link" && have);
                const subs = sourceKids(m.key);
                return (
                  <div key={m.id}>
                    <button type="button" disabled={disabled}
                      onClick={() => setImportSel((cur) => { const n = new Set(cur); if (n.has(m.id)) n.delete(m.id); else n.add(m.id); return n; })}
                      style={{ marginLeft: depth * 20, width: `calc(100% - ${depth * 20}px)` }}
                      className={`my-0.5 flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition ${disabled ? "opacity-55" : "hover:bg-surface-alt"}`}>
                      <span className={`flex size-5 shrink-0 items-center justify-center rounded border ${on ? "border-primary bg-primary text-white" : "border-border"}`}>{on ? <Check className="size-3.5" aria-hidden="true" /> : null}</span>
                      <span className={`min-w-0 flex-1 truncate text-[13px] ${m.type === "group" ? "font-bold" : "font-semibold"} text-heading`}>{m.label}
                        <span className="ml-2 font-mono text-[11px] font-normal text-muted">{m.type === "link" ? m.path : `${subs.length} submenus`}</span>
                      </span>
                      {have ? <span className="rounded bg-surface-alt px-1.5 py-px text-[10.5px] font-semibold text-muted">{m.type === "group" ? "has it" : "already added"}</span> : null}
                    </button>
                    {subs.map((c) => line(c, depth + 1))}
                  </div>
                );
              };
              const tops = sourceKids(null);
              return tops.length ? tops.map((m) => line(m, 0)) : <p className="py-6 text-center text-[13px] text-muted">Nothing here.</p>;
            })()}
          </div>
          <div className="flex items-center justify-between gap-2 rounded-b-3xl border-t border-border bg-surface-alt/40 px-6 py-4">
            <span className="text-[12.5px] text-muted">{importSel.size ? `${importSel.size} selected` : "Nothing selected"}</span>
            <span className="flex gap-2">
              <button type="button" className="nx-btn nx-btn-outline h-10 px-5 text-[13px]" onClick={() => setImportOpen(false)} disabled={importing}>Cancel</button>
              <button type="button" className="nx-btn nx-btn-primary h-10 px-6 text-[13px]" onClick={runImport} disabled={importing || importSel.size === 0}>{importing ? "Adding…" : "Add to this menu"}</button>
            </span>
          </div>
        </div>
      </Modal>

      {/* copy to other users */}
      <Modal isOpen={!!copyFor} onClose={() => !copying && setCopyFor(null)} className="m-4 max-w-[460px]">
        {copyFor && (
          <div className="p-6">
            <h2 className="font-heading text-[17px] font-bold text-heading">Copy “{copyFor.label}” to other users</h2>
            <p className="mt-1.5 text-[13px] text-body">
              {copyFor.type === "group" ? `Copied with its ${countBelow(copyFor)} submenu${countBelow(copyFor) === 1 ? "" : "s"}. ` : ""}
              It lands in the same place in their menu. Anything they already have (same name or same URL) is skipped — nothing is overwritten.
            </p>
            <div className="mt-4 grid gap-2">
              {Object.keys(ROLE_LABEL).filter((r) => r !== copyFor.role).map((r) => {
                const on = copyRoles.includes(r);
                return (
                  <button key={r} type="button" onClick={() => setCopyRoles(on ? copyRoles.filter((x) => x !== r) : [...copyRoles, r])}
                    className={`flex items-center justify-between rounded-xl border px-3.5 py-2.5 text-left text-[13px] font-semibold transition ${on ? "border-primary bg-primary/10 text-primary" : "border-border text-heading hover:border-primary/50"}`}>
                    {ROLE_LABEL[r]}
                    <span className={`flex size-5 items-center justify-center rounded border ${on ? "border-primary bg-primary text-white" : "border-border"}`}>{on ? "✓" : ""}</span>
                  </button>
                );
              })}
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" className="nx-btn nx-btn-outline h-10 px-5 text-[13px]" onClick={() => setCopyFor(null)} disabled={copying}>Cancel</button>
              <button type="button" className="nx-btn nx-btn-primary h-10 px-6 text-[13px]" onClick={copyMenu} disabled={copying || copyRoles.length === 0}>{copying ? "Copying…" : `Copy to ${copyRoles.length || ""}`.trim()}</button>
            </div>
          </div>
        )}
      </Modal>

      {/* delete confirm */}
      <Modal isOpen={!!confirmDelete} onClose={() => setConfirmDelete(null)} className="m-4 max-w-[420px]">
        {confirmDelete && (
          <div className="p-6">
            <h2 className="font-heading text-[17px] font-bold text-heading">Delete {confirmDelete.label}?</h2>
            <p className="mt-2 text-[13px] text-body">
              {confirmDelete.type === "group" && countBelow(confirmDelete) > 0
                ? `Its ${countBelow(confirmDelete)} submenu${countBelow(confirmDelete) === 1 ? "" : "s"} are deleted too. `
                : ""}
              To hide it without losing it, switch it to inactive instead.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" className="nx-btn nx-btn-outline h-10 px-5 text-[13px]" onClick={() => setConfirmDelete(null)}>Cancel</button>
              <button type="button" className="nx-btn nx-btn-danger-solid h-10 px-6 text-[13px]" onClick={remove}>Delete</button>
            </div>
          </div>
        )}
      </Modal>
    </>
  );
}
