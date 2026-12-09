import BrandLogo from "../../../components/common/BrandLogo";
import { Reveal } from "./Common";

const QUICK_LINKS = [
  { href: "#about", label: "About Us" },
  { href: "#services", label: "Services" },
  { href: "#projects", label: "Projects" },
  { href: "#pricing", label: "Pricing" },
];
const SERVICES = ["Business Strategy", "Digital Solutions", "Financial Advisory", "Team Building"];

export default function LandingFooter() {
  return (
    <footer className="footer">
      <div className="container footer-grid">
        <Reveal delay={100}>
          <a href="#home" className="logo" aria-label="FinEdgeAlgo home">
            <BrandLogo className="h-14 w-auto" tone="dark-bg" />
          </a>
          <p>Strategy, design and technology consulting for businesses that want to grow with confidence.</p>
          <div className="footer-social">
            {["Fb", "X", "In", "Ig"].map((s) => (
              <a key={s} href="#">
                {s}
              </a>
            ))}
          </div>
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
          <h4>Services</h4>
          <ul>
            {SERVICES.map((s) => (
              <li key={s}>
                <a href="#">{s}</a>
              </li>
            ))}
          </ul>
        </Reveal>
        <Reveal delay={550}>
          <h4>Contact</h4>
          <ul className="footer-contact">
            <li>12 Market Street, Chennai</li>
            <li>hello@finedgealgo.com</li>
            <li>+91 98765 43210</li>
          </ul>
        </Reveal>
      </div>
      <div className="footer-legal">
        <div className="container">
          <p>© {new Date().getFullYear()} FinEdgeAlgo. All rights reserved.</p>
        </div>
      </div>
    </footer>
  );
}
