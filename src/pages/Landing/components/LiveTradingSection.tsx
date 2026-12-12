import { Activity, ChartColumn, ListChecks, ShieldCheck, TrendingUp, Zap } from "lucide-react";
import { Reveal, ScrollFill } from "./Common";

const FEATURES = [
  { icon: ListChecks, title: "Rule-Based Strategy", text: "Create your own strategy by choosing when to buy, when to sell and when to exit. No coding needed." },
  { icon: Zap, title: "Auto Trade Execution", text: "Once your rules match, orders are placed automatically. No need to sit in front of the screen." },
  { icon: ShieldCheck, title: "Real-Time Stop Loss", text: "Your trade is watched live, and the algo exits when your stop loss is hit." },
  { icon: TrendingUp, title: "Trailing Stop Loss", text: "When your trade moves in profit, the stop loss moves along with it." },
  { icon: Activity, title: "NSE And Crypto", text: "Use the same easy algo for the Indian stock market and for crypto." },
  { icon: ChartColumn, title: "PnL Analysis", text: "See your profit and loss by day, week and month in clear charts." },
];

export default function LiveTradingSection() {
  return (
    <section className="section guide alt-bg" id="execution">
      <div className="container">
        <div className="section-head center">
          <Reveal as="span" className="eyebrow">
            Key Features
          </Reveal>
          <ScrollFill text="Set Your Rules. Let The Algo Trade." />
        </div>
        <div className="grid-3">
          {FEATURES.map(({ icon: Icon, title, text }, i) => (
            <Reveal key={title} delay={(i % 3) * 150} className="guide-card guide-feature">
              <span className="guide-icon">
                <Icon size={28} aria-hidden="true" />
              </span>
              <h3>{title}</h3>
              <p>{text}</p>
            </Reveal>
          ))}
        </div>
        <p className="guide-note">Trading involves risk. A stop loss cannot guarantee the exit price.</p>
      </div>
    </section>
  );
}
