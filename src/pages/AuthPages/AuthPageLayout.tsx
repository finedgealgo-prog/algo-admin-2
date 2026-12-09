import type React from "react";
import { Link } from "react-router";
import BrandLogo from "../../components/common/BrandLogo";
import { useTheme } from "../../context/ThemeContext";
import "./Auth.css";

const BARS = [38, 52, 44, 66, 58, 80, 72, 96];

export function Logo() {
  return (
    <Link to="/" className="logo" aria-label="FinEdgeAlgo home">
      <BrandLogo className="h-20 w-auto" tone="teal-bg" />
    </Link>
  );
}

export function ThemeToggle() {
  const { toggleTheme } = useTheme();
  return (
    <button type="button" className="theme-toggle" aria-label="Toggle dark mode" onClick={toggleTheme}>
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

/** Form on the left, FinEdgeAlgo brand panel on the right (desktop only). */
export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="auth-page">
      <main className="auth-main">
        <div className="auth-top au-in">
          <Link to="/" className="auth-back">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M19 12H5M11 18l-6-6 6-6" />
            </svg>
            Back to home
          </Link>
          <ThemeToggle />
        </div>
        <div className="auth-body">{children}</div>
      </main>

      <aside className="auth-aside">
        <span className="orbit one" />
        <span className="orbit two" />
        <div className="au-in" style={{ "--d": "100ms" } as React.CSSProperties}>
          <Logo />
        </div>

        <div className="aside-copy au-in" style={{ "--d": "250ms" } as React.CSSProperties}>
          <h2>
            Turn insight into <span>momentum.</span>
          </h2>
          <p>One workspace for strategy, numbers and the people behind them. Sign in and pick up right where your team left off.</p>
        </div>

        <div className="aside-cards au-in" style={{ "--d": "400ms" } as React.CSSProperties}>
          <div className="glass stat">
            <small>Quarterly growth</small>
            <div className="big">
              +38.6%<sup>▲ 12%</sup>
            </div>
            <div className="bars">
              {BARS.map((h, i) => (
                <i key={i} style={{ height: `${h}%`, animationDelay: `${600 + i * 80}ms` }} />
              ))}
            </div>
          </div>
          <div className="glass quote">
            <p>“The clearest picture of our business we've ever had, and the team actually enjoys using it.”</p>
            <div className="who">
              <span className="av">PR</span>
              <span>
                <b>Priya Raman</b>
                Operations Lead
              </span>
            </div>
          </div>
        </div>

        <div className="aside-foot au-in" style={{ "--d": "550ms" } as React.CSSProperties}>
          <div className="stack">
            {["AK", "SM", "JD", "RV"].map((s) => (
              <span key={s}>{s}</span>
            ))}
          </div>
          <span>
            Trusted by <b>2,400+</b> growing teams
          </span>
        </div>
      </aside>
    </div>
  );
}
