import { useState } from "react";
import { Link } from "react-router";
import { useTheme } from "../../../context/ThemeContext";
import { useAuth } from "../../../context/AuthContext";
import BrandLogo from "../../../components/common/BrandLogo";
import { useScrollFrame } from "../hooks";
import { ArrowIcon } from "./Common";

const NAV_LINKS = [
  { id: "home", label: "Home" },
  { id: "services", label: "Features" },
  { id: "about", label: "About" },
  { id: "projects", label: "How It Works" },
  { id: "pricing", label: "Plans" },
  { id: "news", label: "Learn" },
];

const Logo = () => (
  <a href="#home" className="logo" aria-label="FinEdgeAlgo home">
    <BrandLogo className="h-[60px] w-auto" />
  </a>
);

type Props = { menuOpen: boolean; setMenuOpen: (open: boolean) => void };

// Login pill for visitors; once signed in the same pill becomes "Dashboard" with the user's avatar
function AuthCta({ className, onClick }: { className: string; onClick?: () => void }) {
  const { user, isLoading } = useAuth();
  if (user && !isLoading) {
    const initial = (user.name || user.mobile || "U").trim().charAt(0).toUpperCase();
    return (
      <Link to={user.is_admin ? "/admin/dashboard" : "/dashboard"} className={`hop-btn ${className}`} onClick={onClick} title={user.name || user.mobile}>
        <span className="hop-icon hop-in">
          <ArrowIcon />
        </span>
        <span className="hop-label">Dashboard</span>
        <span className="hop-icon hop-out nav-avatar" aria-hidden="true">{initial}</span>
      </Link>
    );
  }
  return (
    <Link to="/signin" className={`hop-btn ${className}`} onClick={onClick}>
      <span className="hop-icon hop-in">
        <ArrowIcon />
      </span>
      <span className="hop-label">Login</span>
      <span className="hop-icon hop-out">
        <ArrowIcon />
      </span>
    </Link>
  );
}

export default function LandingHeader({ menuOpen, setMenuOpen }: Props) {
  const { toggleTheme } = useTheme();
  const [sticky, setSticky] = useState(false);
  const [active, setActive] = useState("home");

  useScrollFrame(() => {
    setSticky(window.scrollY > 250);
    // Highlight the last section whose top has passed just under the header
    const pos = window.scrollY + 160;
    let current = NAV_LINKS[0].id;
    NAV_LINKS.forEach(({ id }) => {
      const el = document.getElementById(id);
      if (el && el.getBoundingClientRect().top + window.scrollY <= pos) current = id;
    });
    setActive(current);
  });

  return (
    <>
      <header id="header" className={sticky ? "sticky" : ""}>
        <div className="navbar">
          <div className="navbar-inner">
            <Logo />
            <nav className="main-nav">
              <ul>
                {NAV_LINKS.map(({ id, label }) => (
                  <li key={id}>
                    <a href={`#${id}`} className={active === id ? "active" : ""}>
                      {label}
                    </a>
                  </li>
                ))}
              </ul>
            </nav>
            <div className="nav-actions">
              <button className="theme-toggle" aria-label="Toggle dark mode" onClick={toggleTheme}>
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
              <AuthCta className="nav-cta" />
              <button className="burger" aria-label="Open menu" onClick={() => setMenuOpen(true)}>
                <span />
                <span />
                <span />
              </button>
            </div>
          </div>
        </div>
      </header>

      <div className="drawer-overlay" onClick={() => setMenuOpen(false)} />
      <aside className="drawer" aria-hidden={!menuOpen}>
        <div className="drawer-head">
          <Logo />
          <button className="drawer-close" aria-label="Close menu" onClick={() => setMenuOpen(false)}>
            &times;
          </button>
        </div>
        <ul className="drawer-nav">
          {NAV_LINKS.map(({ id, label }, i) => (
            <li key={id} style={{ transitionDelay: `${0.15 + i * 0.07}s` }}>
              <a href={`#${id}`} onClick={() => setMenuOpen(false)}>
                {label}
              </a>
            </li>
          ))}
        </ul>
        <AuthCta className="drawer-login" onClick={() => setMenuOpen(false)} />
        <div className="drawer-contact">
          <h4>Support</h4>
          <p>support@finedgealgo.com</p>
        </div>
      </aside>
    </>
  );
}
