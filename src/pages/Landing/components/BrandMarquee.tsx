import { Fragment } from "react";

const TOPICS = ["Rules Before Rupees", "Backtest First", "Momentum Investing", "NIFTY & SENSEX Options", "BTC & ETH Options", "Algo Trading"];

export default function BrandMarquee() {
  // Two copies so the -50% loop is seamless
  const items = [...TOPICS, ...TOPICS];
  return (
    <div className="brand-marquee">
      <div className="marquee-track">
        {items.map((name, i) => (
          <Fragment key={i}>
            <span>{name}</span>
            <span>✦</span>
          </Fragment>
        ))}
      </div>
    </div>
  );
}
