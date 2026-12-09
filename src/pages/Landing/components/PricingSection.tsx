import { useRef, useState } from "react";
import { Reveal, ScrollFill } from "./Common";

const PLANS = [
  {
    name: "Starter",
    desc: "For small teams getting started.",
    monthly: 49,
    yearly: 39,
    features: ["Strategy session", "Market analysis", "Support by email"],
    missing: ["Dedicated manager"],
  },
  {
    name: "Business",
    desc: "For growing companies.",
    monthly: 99,
    yearly: 79,
    featured: true,
    features: ["Everything in Starter", "Quarterly roadmap", "Priority support", "Dedicated manager"],
    missing: [],
  },
  {
    name: "Enterprise",
    desc: "For large organisations.",
    monthly: 199,
    yearly: 159,
    features: ["Everything in Business", "On-site workshops", "24/7 phone support", "Custom integrations"],
    missing: [],
  },
];

export default function PricingSection() {
  const [yearly, setYearly] = useState(false);
  // Prices flip out, swap while hidden, then flip back in
  const [shownYearly, setShownYearly] = useState(false);
  const [flipping, setFlipping] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const setBilling = (next: boolean) => {
    setYearly(next);
    setFlipping(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      setShownYearly(next);
      setFlipping(false);
    }, 250);
  };

  return (
    <section className="section pricing" id="pricing">
      <div className="container">
        <div className="section-head center">
          <Reveal as="span" className="eyebrow">
            Pricing Plans
          </Reveal>
          <ScrollFill text="Simple Plans For Every Stage" />
          <Reveal delay={300} className="billing-toggle">
            <span className={yearly ? "" : "active"} onClick={() => setBilling(false)}>
              Monthly
            </span>
            <button className={`switch ${yearly ? "on" : ""}`} aria-label="Toggle billing" onClick={() => setBilling(!yearly)}>
              <span />
            </button>
            <span className={yearly ? "active" : ""} onClick={() => setBilling(true)}>
              Yearly <em>-20%</em>
            </span>
          </Reveal>
        </div>
        <div className="grid-3">
          {PLANS.map((plan, i) => (
            <Reveal key={plan.name} delay={150 + i * 150} className={`price-card ${plan.featured ? "featured" : ""}`}>
              {plan.featured && <span className="badge">Popular</span>}
              <h4>{plan.name}</h4>
              <p className="price-desc">{plan.desc}</p>
              <div className="price">
                <sup>$</sup>
                <span className={`amount ${flipping ? "flip" : ""}`}>{shownYearly ? plan.yearly : plan.monthly}</span>
                <sub>/mo</sub>
              </div>
              <ul>
                {plan.features.map((f) => (
                  <li key={f}>{f}</li>
                ))}
                {plan.missing.map((f) => (
                  <li key={f} className="off">
                    {f}
                  </li>
                ))}
              </ul>
              <a href="#" className={`btn ${plan.featured ? "btn-primary" : "btn-outline"}`}>
                <span>Choose Plan</span>
              </a>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}
