import { useState } from "react";
import { Link } from "react-router";
import { useTheme } from "../../../context/ThemeContext";
import BrandLogo from "../../../components/common/BrandLogo";
import { useScrollFrame } from "../hooks";
import { ArrowIcon } from "./Common";

const NAV_LINKS = [
  { id: "home", label: "Home" },
  { id: "services", label: "Services" },
  { id: "about", label: "About" },
  { id: "projects", label: "Projects" },
  { id: "pricing", label: "Pricing" },
  { id: "news", label: "News" },
];

const SOCIAL = [
  { label: "Facebook", d: "M14 8h3V4h-3a4 4 0 0 0-4 4v2H8v4h2v6h4v-6h3l1-4h-4V8z" },
  { label: "X", d: "M4 4l16 16M20 4L4 20" },
  { label: "YouTube", d: "M10 9v6l5-3zM3 12c0-3 .3-5 1.5-5.6C6 5.6 18 5.6 19.5 6.4 20.7 7 21 9 21 12s-.3 5-1.5 5.6c-1.5.8-13.5.8-15 0C3.3 17 3 15 3 12z" },
  { label: "LinkedIn", d: "M6 9v10M6 5v.01M10 19v-6a3 3 0 0 1 6 0v6M10 10v9" },
];

const Logo = () => (
  <a href="#home" className="logo" aria-label="FinEdgeAlgo home">
    <BrandLogo className="h-[60px] w-auto" />
  </a>
);

type Props = { menuOpen: boolean; setMenuOpen: (open: boolean) => void };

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
              <div className="nav-social">
                {SOCIAL.map(({ label, d }) => (
                  <a key={label} href="#" aria-label={label}>
                    <svg viewBox="0 0 24 24">
                      <path d={d} />
                    </svg>
                  </a>
                ))}
              </div>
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
              <Link to="/signin" className="hop-btn nav-cta">
                <span className="hop-icon hop-in">
                  <ArrowIcon />
                </span>
                <span className="hop-label">Login</span>
                <span className="hop-icon hop-out">
                  <ArrowIcon />
                </span>
              </Link>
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
        <Link to="/signin" className="hop-btn drawer-login" onClick={() => setMenuOpen(false)}>
          <span className="hop-icon hop-in">
            <ArrowIcon />
          </span>
          <span className="hop-label">Login</span>
          <span className="hop-icon hop-out">
            <ArrowIcon />
          </span>
        </Link>
        <div className="drawer-contact">
          <h4>Contact Info</h4>
          <p>12 Market Street, Chennai</p>
          <p>hello@finedgealgo.com</p>
          <p>+91 98765 43210</p>
        </div>
      </aside>
    </>
  );
}
