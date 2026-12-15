import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { ChevronDown, ChevronLeft, ChevronRight, LogOut, UserRound, X } from "lucide-react";
import BrandLogo from "../components/common/BrandLogo";
import { useScannerAccess } from "../utils/scannerAccess";
import { useAppMenus } from "../utils/appMenus";
import { useAuth } from "../context/AuthContext";
import { useTheme } from "../context/ThemeContext";
import { ADMIN_NAV_ITEMS, ADMIN_SCANNER_ITEM, INVESTOR_NAV_ITEMS, INVESTORS_NAV_ITEM, NAV_ITEMS, SUBADMIN_NAV_ITEMS, isHrefActive, isItemActive, type NavItem, type SubItem, investorScannerItem } from "./navItems";

// Ported from algo-admin's layout/TopMenu.tsx — same menus and behaviour (hover
// dropdowns, scroll arrows, mobile drawer). The look follows the landing page's sticky
// header (76px bar, 26px logo, Inter 16px links, 44px round buttons, burger under 1200px);
// its classes live in index.css under "Top menu".

function Logo() {
  return (
    <Link to="/dashboard" className="flex min-w-0 shrink-0 items-center" aria-label="FinEdgeAlgo home">
      <BrandLogo className="h-[60px] w-auto" />
    </Link>
  );
}

function ThemeButton() {
  const { toggleTheme } = useTheme();
  return (
    <button type="button" onClick={toggleTheme} aria-label="Toggle dark mode" className="topmenu-theme">
      <svg className="sun" viewBox="0 0 24 24">
        <circle cx="12" cy="12" r="4.5" />
        <g stroke="currentColor" strokeWidth="2" strokeLinecap="round">
          <path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
        </g>
      </svg>
      <svg className="moon" viewBox="0 0 24 24">
        <path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z" />
      </svg>
    </button>
  );
}

function UserMenu() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const initial = (user?.name || user?.mobile || "U").trim().charAt(0).toUpperCase();

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, []);

  return (
    <div ref={ref} className="relative">
      <button type="button" onClick={() => setOpen((o) => !o)} className="relative block shrink-0" aria-label="Account menu">
        <span className="flex h-11 w-11 items-center justify-center rounded-full bg-gradient-to-br from-primary to-[#4cc3d6] font-heading text-base font-bold text-white">
          {initial}
        </span>
        <span className="absolute bottom-0 right-0 h-3 w-3 rounded-full border-2 border-card bg-success" />
      </button>
      {open && (
        <div className="topmenu-card desktop-submenu-pop absolute right-0 top-[58px] z-50 w-60 overflow-hidden">
          <div className="border-b border-border px-4 py-3">
            <p className="truncate font-heading text-sm font-semibold text-heading">{user?.name || "User"}</p>
            <p className="truncate text-xs text-muted">{user?.email || (user?.mobile && `+91 ${user.mobile}`)}</p>
          </div>
          <Link
            to="/profile"
            onClick={() => setOpen(false)}
            className="flex w-full items-center gap-2.5 px-4 py-3 text-sm font-medium text-body transition-colors hover:bg-surface-alt hover:text-primary"
          >
            <UserRound className="h-4 w-4" />
            My Profile
          </Link>
          <button
            type="button"
            onClick={() => {
              logout();
              navigate("/signin");
            }}
            className="flex w-full items-center gap-2.5 px-4 py-3 text-sm font-medium text-body transition-colors hover:bg-surface-alt hover:text-primary"
          >
            <LogOut className="h-4 w-4" />
            Sign out
          </button>
        </div>
      )}
    </div>
  );
}

export default function TopMenu() {
  const { pathname } = useLocation();
  const { user } = useAuth();
  const isAdmin = Boolean(user?.is_admin);
  const isInvestor = user?.role === "investor";
  // investors get finEdge Scanner only when the admin switched it on for them (global + their own)
  const scannerAccess = useScannerAccess(isInvestor);
  // menus come from the database (Admin → Menu Management); the built-in ones are only a fallback
  const dynamic = useAppMenus();
  const builtIn = isInvestor ? (scannerAccess?.menu_enabled ? [...INVESTOR_NAV_ITEMS, investorScannerItem(scannerAccess)] : INVESTOR_NAV_ITEMS)
    : isAdmin ? [...ADMIN_NAV_ITEMS, ADMIN_SCANNER_ITEM, INVESTORS_NAV_ITEM]
    : user?.role === "subadmin" ? [...SUBADMIN_NAV_ITEMS, INVESTORS_NAV_ITEM]
    : NAV_ITEMS;
  const navItems = dynamic.items ?? (dynamic.items === undefined ? [] : builtIn);
  const [openDesktopMenu, setOpenDesktopMenu] = useState<string | null>(null);
  const [openMobileMenu, setOpenMobileMenu] = useState<string>(
    navItems.find((item) => isItemActive(pathname, item))?.id ?? "",
  );
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const desktopNavRef = useRef<HTMLDivElement>(null);
  const desktopDropdownRef = useRef<HTMLDivElement>(null);
  const desktopItemRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const desktopCloseTimerRef = useRef<number | null>(null);
  const [desktopCanScrollLeft, setDesktopCanScrollLeft] = useState(false);
  const [desktopCanScrollRight, setDesktopCanScrollRight] = useState(false);
  const [desktopDropdownStyle, setDesktopDropdownStyle] = useState<{ left: number; top: number } | null>(null);

  useEffect(() => {
    const navElement = desktopNavRef.current;
    if (!navElement) return;

    const updateDesktopScrollState = () => {
      const { scrollLeft, scrollWidth, clientWidth } = navElement;
      setDesktopCanScrollLeft(scrollLeft > 4);
      setDesktopCanScrollRight(scrollLeft + clientWidth < scrollWidth - 4);
    };

    updateDesktopScrollState();
    navElement.addEventListener("scroll", updateDesktopScrollState);
    window.addEventListener("resize", updateDesktopScrollState);

    return () => {
      navElement.removeEventListener("scroll", updateDesktopScrollState);
      window.removeEventListener("resize", updateDesktopScrollState);
    };
  }, []);

  useEffect(() => {
    function handlePointerDown(event: MouseEvent) {
      if (
        desktopNavRef.current &&
        !desktopNavRef.current.contains(event.target as Node) &&
        !desktopDropdownRef.current?.contains(event.target as Node)
      ) {
        setOpenDesktopMenu(null);
      }
    }

    document.addEventListener("mousedown", handlePointerDown);
    return () => document.removeEventListener("mousedown", handlePointerDown);
  }, []);

  useEffect(() => {
    const updateDesktopDropdownPosition = () => {
      if (!openDesktopMenu) {
        setDesktopDropdownStyle(null);
        return;
      }

      const anchor = desktopItemRefs.current[openDesktopMenu];
      if (!anchor) return;

      const rect = anchor.getBoundingClientRect();
      setDesktopDropdownStyle({ left: rect.left, top: rect.bottom + 6 });
    };

    updateDesktopDropdownPosition();
    window.addEventListener("resize", updateDesktopDropdownPosition);
    window.addEventListener("scroll", updateDesktopDropdownPosition, true);

    return () => {
      window.removeEventListener("resize", updateDesktopDropdownPosition);
      window.removeEventListener("scroll", updateDesktopDropdownPosition, true);
    };
  }, [openDesktopMenu]);

  useEffect(() => {
    document.body.style.overflow = mobileSidebarOpen ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [mobileSidebarOpen]);

  useEffect(() => {
    return () => {
      if (desktopCloseTimerRef.current) {
        window.clearTimeout(desktopCloseTimerRef.current);
      }
    };
  }, []);

  // Close any open dropdown / mobile drawer on navigation.
  useEffect(() => {
    setOpenDesktopMenu(null);
    setMobileSidebarOpen(false);
  }, [pathname]);

  const openDesktopSubmenu = (menuId: string) => {
    if (desktopCloseTimerRef.current) {
      window.clearTimeout(desktopCloseTimerRef.current);
      desktopCloseTimerRef.current = null;
    }
    setOpenDesktopMenu(menuId);
  };

  const scheduleDesktopSubmenuClose = () => {
    if (desktopCloseTimerRef.current) {
      window.clearTimeout(desktopCloseTimerRef.current);
    }
    desktopCloseTimerRef.current = window.setTimeout(() => {
      setOpenDesktopMenu(null);
      desktopCloseTimerRef.current = null;
    }, 260);
  };

  const renderDesktopSubItems = (children: SubItem[]) =>
    children.map((sub) => {
      if (sub.heading) {
        return <div key={`h-${sub.label}-${sub.depth}`} className="px-3.5 pb-1 pt-3 text-[0.7rem] font-bold uppercase tracking-[0.12em] text-muted" style={{ paddingLeft: 14 + (sub.depth ?? 0) * 12 }}>{sub.label}</div>;
      }
      const active = isHrefActive(pathname, sub.href);
      return (
        <Link
          key={`${sub.label}-${sub.href}`}
          to={sub.href}
          {...(sub.newTab ? { target: "_blank", rel: "noopener noreferrer" } : {})}
          style={sub.depth ? { marginLeft: sub.depth * 12 } : undefined}
          className={`group relative flex w-full items-center rounded-xl py-2.5 pr-3 text-left text-[0.92rem] transition-colors duration-200 ${
            active ? "bg-primary/10 font-semibold text-primary" : "text-body hover:bg-surface-alt hover:text-primary"
          }`}
        >
          <span
            className={`absolute left-0 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-full bg-primary transition-opacity ${
              active ? "opacity-100" : "opacity-0 group-hover:opacity-60"
            }`}
          />
          <span className={`flex-1 pl-3.5 transition-transform duration-200 ${active ? "translate-x-1" : "group-hover:translate-x-1"}`}>
            {sub.label}
          </span>
        </Link>
      );
    });

  const renderMobileSubItems = (children: SubItem[]) =>
    children.map((sub, index) => {
      if (sub.heading) {
        return <div key={`h-${sub.label}-${sub.depth}`} className="py-2 pl-4 text-[0.72rem] font-bold uppercase tracking-[0.12em] text-muted" style={{ paddingLeft: 16 + (sub.depth ?? 0) * 12 }}>{sub.label}</div>;
      }
      const active = isHrefActive(pathname, sub.href);
      return (
        <Link
          key={`${sub.label}-${sub.href}`}
          to={sub.href}
          style={sub.depth ? { marginLeft: sub.depth * 12 } : undefined}
          className={`group relative flex w-full items-center gap-3 rounded-r-xl py-3 pl-4 pr-3 text-left text-[0.94rem] transition-all ${
            active ? "topmenu-mobile-subitem-active font-medium text-primary" : "text-body hover:bg-primary/10 hover:text-primary"
          }`}
        >
          <span
            className={`absolute left-0 top-0 w-px ${active ? "topmenu-mobile-subitem-rail-active" : "bg-border"} ${
              index === children.length - 1 ? "h-[65%]" : "h-full"
            }`}
          />
          <span
            className={`absolute left-0 top-1/2 h-px w-3 -translate-y-1/2 ${active ? "topmenu-mobile-subitem-branch-active" : "bg-border"}`}
          />
          <span
            className={`relative z-10 h-2 w-2 shrink-0 rounded-full ${
              active ? "topmenu-mobile-subitem-dot-active bg-primary" : "bg-border group-hover:bg-primary/55"
            }`}
          />
          <span className="relative z-10 flex-1">{sub.label}</span>
          {active && (
            <span className="relative z-10 rounded-full border border-primary/20 bg-card px-2 py-0.5 text-[0.68rem] font-semibold uppercase tracking-[0.12em] text-primary">
              Live
            </span>
          )}
        </Link>
      );
    });

  const renderDesktopNavItem = (item: NavItem) => {
    const active = isItemActive(pathname, item);
    const link = `topmenu-link ${active ? "active" : ""}`;

    if (item.children?.length) {
      const isOpen = openDesktopMenu === item.id;

      return (
        <div
          key={item.id}
          ref={(node) => {
            desktopItemRefs.current[item.id] = node;
          }}
          className="relative flex h-full shrink-0 items-center"
          onMouseEnter={() => openDesktopSubmenu(item.id)}
          onMouseLeave={scheduleDesktopSubmenuClose}
        >
          <div onClick={() => openDesktopSubmenu(item.id)} className={`${link} ${isOpen ? "open" : ""}`}>
            <span>{item.label}</span>
            <ChevronDown className="chev" />
          </div>
        </div>
      );
    }

    return (
      <Link key={item.id} to={item.href ?? "#"} className={link}>
        <span>{item.label}</span>
      </Link>
    );
  };

  const renderMobileSidebarItem = (item: NavItem) => {
    const Icon = item.icon;
    const active = isItemActive(pathname, item);
    const iconBox = (on: boolean) =>
      `flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${on ? "bg-primary/12 text-primary" : "bg-surface-alt text-body"}`;

    if (item.children?.length) {
      const isOpen = openMobileMenu === item.id;

      return (
        <div key={item.id} className="mb-1.5">
          <div
            onClick={() => setOpenMobileMenu((prev) => (prev === item.id ? "" : item.id))}
            className="flex w-full cursor-pointer items-center justify-between rounded-lg px-2 py-2.5 text-left transition-all hover:bg-surface-alt"
          >
            <span className="flex min-w-0 items-center gap-3">
              <span className={iconBox(active || isOpen)}>
                <Icon className="h-4 w-4" />
              </span>
              <span className={`truncate text-[0.97rem] font-semibold ${active || isOpen ? "text-primary" : "text-heading"}`}>
                {item.label}
              </span>
            </span>
            <ChevronDown className={`h-4 w-4 shrink-0 text-muted transition-transform ${isOpen ? "rotate-180 text-primary" : ""}`} />
          </div>

          <div className={`grid transition-all duration-200 ${isOpen ? "grid-rows-[1fr] pt-1.5 opacity-100" : "grid-rows-[0fr] opacity-0"}`}>
            <div className="overflow-hidden">
              <div className="ml-10 pl-2">{renderMobileSubItems(item.children)}</div>
            </div>
          </div>
        </div>
      );
    }

    return (
      <Link
        key={item.id}
        to={item.href ?? "#"}
        className="mb-1.5 flex w-full items-center gap-3 rounded-lg px-2 py-2.5 text-left transition-all hover:bg-surface-alt"
      >
        <span className={iconBox(active)}>
          <Icon className="h-4 w-4" />
        </span>
        <span className={`truncate text-[0.97rem] font-semibold ${active ? "text-primary" : "text-heading"}`}>{item.label}</span>
      </Link>
    );
  };

  const scrollDesktopNav = (direction: "left" | "right") => {
    desktopNavRef.current?.scrollBy({ left: direction === "left" ? -220 : 220, behavior: "smooth" });
  };

  const openDesktopItem: NavItem | undefined = openDesktopMenu
    ? navItems.find((item) => item.id === openDesktopMenu && item.children?.length)
    : undefined;

  const arrowClass = (show: boolean) =>
    `topmenu-scroll-arrow flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full bg-primary text-white transition-all ${
      show ? "opacity-100" : "pointer-events-none opacity-0"
    }`;

  return (
    <div className="font-body">
      <header className="topmenu-bar">
        <div className="topmenu-inner">
          <Logo />

          <div className="topmenu-nav">
            <div className={arrowClass(desktopCanScrollLeft)} onClick={() => scrollDesktopNav("left")}>
              <ChevronLeft className="h-4 w-4" />
            </div>

            <div ref={desktopNavRef} className="topmenu-scroll">
              <nav className="topmenu-links">{navItems.map(renderDesktopNavItem)}</nav>
            </div>

            <div className={arrowClass(desktopCanScrollRight)} onClick={() => scrollDesktopNav("right")}>
              <ChevronRight className="h-4 w-4" />
            </div>
          </div>

          <div className="flex shrink-0 items-center justify-end gap-4">
            <ThemeButton />
            <UserMenu />
            <button type="button" onClick={() => setMobileSidebarOpen(true)} className="topmenu-burger" aria-label="Open navigation menu">
              <span />
              <span />
              <span />
            </button>
          </div>
        </div>
      </header>
      <div className="h-[76px] shrink-0" />

      {openDesktopItem?.children && desktopDropdownStyle && (
        <div
          ref={desktopDropdownRef}
          className="desktop-submenu-pop topmenu-card fixed z-[100000] hidden min-w-[230px] p-2 min-[1200px]:block"
          style={{ left: desktopDropdownStyle.left, top: desktopDropdownStyle.top }}
          onMouseEnter={() => openDesktopSubmenu(openDesktopItem.id)}
          onMouseLeave={scheduleDesktopSubmenuClose}
        >
          {renderDesktopSubItems(openDesktopItem.children)}
        </div>
      )}

      <div className={`fixed inset-0 z-[70] min-[1200px]:hidden ${mobileSidebarOpen ? "pointer-events-auto" : "pointer-events-none"}`}>
        <div
          className={`absolute inset-0 bg-[#011316]/45 transition-opacity duration-300 ${mobileSidebarOpen ? "opacity-100" : "opacity-0"}`}
          onClick={() => setMobileSidebarOpen(false)}
        />

        <aside
          className={`absolute inset-y-0 left-0 z-[71] flex h-full w-[calc(100vw-24px)] max-w-[320px] flex-col border-r border-border bg-card shadow-[0_24px_60px_rgba(15,23,42,0.18)] transition-transform duration-300 ease-out ${
            mobileSidebarOpen ? "translate-x-0" : "-translate-x-full"
          }`}
        >
          <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-4">
            <Logo />
            <button
              type="button"
              onClick={() => setMobileSidebarOpen(false)}
              className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-body transition-colors hover:bg-surface-alt"
              aria-label="Close navigation menu"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto bg-surface px-3 pb-4 pt-3">{navItems.map(renderMobileSidebarItem)}</div>
        </aside>
      </div>
    </div>
  );
}
