import { Link } from "react-router";
import BrandLogo from "../../../components/common/BrandLogo";
import { Reveal } from "./Common";

const QUICK_LINKS = [
  { href: "#about", label: "About" },
  { href: "#services", label: "Features" },
  { href: "#projects", label: "How It Works" },
  { href: "#pricing", label: "Plans" },
];
const FEATURES = ["Strategy Configuration", "Backtesting", "Momentum Investing", "Algo Trading"];

export default function LandingFooter() {
  return (
    <footer className="footer">
      <div className="container footer-grid">
        <Reveal delay={100}>
          <a href="#home" className="logo" aria-label="FinEdgeAlgo home">
            <BrandLogo className="h-14 w-auto" tone="dark-bg" />
          </a>
          <p>Rules before rupees. Algo trading software to build, backtest and automate your own strategies in Indian markets and crypto.</p>
        </Reveal>
        <Reveal delay={250}>
          <h4>Quick Links</h4>
          <ul>
            {QUICK_LINKS.map((l) => (
              <li key={l.href}>
                <a href={l.href}>{l.label}</a>
              </li>
            ))}
          </ul>
        </Reveal>
        <Reveal delay={400}>
          <h4>Features</h4>
          <ul>
            {FEATURES.map((s) => (
              <li key={s}>
                <a href="#services">{s}</a>
              </li>
            ))}
          </ul>
        </Reveal>
        <Reveal delay={550}>
          <h4>Contact</h4>
          <ul className="footer-contact">
            <li>support@finedgealgo.com</li>
          </ul>
        </Reveal>
      </div>
      <div className="container footer-risk">
        <h4>Risk Disclosure &amp; Disclaimer</h4>
        <p>
          FinEdgeAlgo is a software platform. It is not a stock broker or an exchange, and it does not provide investment
          advice, research recommendations or assured returns. All strategy settings and trading decisions are made by the
          user, who is responsible for the results.
        </p>
        <p>
          Trading and investing in securities, especially futures and options, involves substantial risk and you can lose
          money. Backtested and forward-tested results are hypothetical, do not reflect all real market conditions and do
          not guarantee future performance. Automated trading can also be affected by software, internet, data or broker
          failures.
        </p>
        <p>
          Crypto products are unregulated and can be highly risky. There may be no regulatory recourse for any loss from
          such transactions. Please check that the products you use are permitted for you, and consult a qualified
          financial or tax adviser where needed.
        </p>
        <p>
          All product names and trademarks belong to their respective owners. Mentioning a broker, exchange or index does
          not imply partnership or endorsement.
        </p>
      </div>
      <div className="footer-legal">
        <div className="container">
          <p>© {new Date().getFullYear()} FinEdgeAlgo. All rights reserved.</p>
          <p className="footer-policies">
            <Link to="/privacy-policy">Privacy Policy</Link>
            <Link to="/terms">Terms of Service</Link>
            <Link to="/refund-policy">Refund Policy</Link>
          </p>
        </div>
      </div>
    </footer>
  );
}
