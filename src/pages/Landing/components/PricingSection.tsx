import { Link } from "react-router";
import { Reveal, ScrollFill } from "./Common";

// No prices here on purpose: plans are managed from the admin panel and shown after sign-in.
const PLANS = [
  {
    name: "Backtest",
    desc: "See how your strategy did earlier.",
    unit: "Past data",
    features: ["Backtest credits, used per run", "Strategy configuration", "P&L and drawdown reports"],
  },
  {
    name: "Forward Test",
    desc: "Try it today without real money.",
    unit: "Practice",
    featured: true,
    features: ["Its own credit pool", "No real orders placed", "Track positions and MTM"],
  },
  {
    name: "Live Trade",
    desc: "Your rules, working in your account.",
    unit: "Real money",
    features: ["Its own credit pool", "Broker / exchange connection", "Live position monitoring"],
  },
];

export default function PricingSection() {
  return (
    <section className="section pricing" id="pricing">
      <div className="container">
        <div className="section-head center">
          <Reveal as="span" className="eyebrow">
            Credit Plans
          </Reveal>
          <ScrollFill text="Start With A Test. Add The Rest Later." />
          <Reveal as="p" delay={300}>
            Current prices, validity and inclusions are shown inside your account. Brokerage, exchange fees and taxes are
            charged separately by your broker or exchange.
          </Reveal>
        </div>
        <div className="grid-3">
          {PLANS.map((plan, i) => (
            <Reveal key={plan.name} delay={150 + i * 150} className={`price-card ${plan.featured ? "featured" : ""}`}>
              <h4>{plan.name}</h4>
              <p className="price-desc">{plan.desc}</p>
              <div className="price">
                <span className="plan-unit">{plan.unit}</span>
              </div>
              <ul>
                {plan.features.map((f) => (
                  <li key={f}>{f}</li>
                ))}
              </ul>
              <Link to="/signup" className={`btn ${plan.featured ? "btn-primary" : "btn-outline"}`}>
                <span>Get Started</span>
              </Link>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}
