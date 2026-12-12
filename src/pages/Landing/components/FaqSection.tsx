import { useState } from "react";
import { Reveal, ScrollFill } from "./Common";

const FAQS = [
  {
    q: "What exactly is algo trading?",
    a: "You decide in advance when to enter, when to exit and how much to risk. Software watches the market and acts on those rules, so you do not have to decide in the heat of the moment.",
  },
  {
    q: "Do you cover both Indian markets and crypto?",
    a: "Yes. We do algo trading on Indian index options such as NIFTY, BANKNIFTY and SENSEX, and on BTC and ETH options in crypto.",
  },
  {
    q: "Which brokers and exchanges can I connect?",
    a: "Broker setup currently includes Zerodha, Dhan and FlatTrade for Indian markets, and Delta Exchange for crypto. Your account stays with them.",
  },
  {
    q: "What is momentum investing?",
    a: "An approach that ranks stocks by recent price strength and holds the higher-ranked ones, reviewing the list at fixed intervals. It can lose money when trends reverse.",
  },
  {
    q: "Do backtest results guarantee profit?",
    a: "No. Backtests are hypothetical calculations on past data. Actual results can be very different, including a loss of capital.",
  },
  {
    q: "Do you give tips or investment advice?",
    a: "No. FinEdgeAlgo is a software tool. Nothing on it is a recommendation to buy or sell. Please consult a SEBI-registered adviser if you need advice.",
  },
];

export default function FaqSection() {
  const [open, setOpen] = useState<number | null>(0);

  return (
    <section className="section faq alt-bg">
      <div className="container faq-grid">
        <Reveal anim="fade-right" className="faq-visual">
          <div className="art art-faq" />
          <div className="faq-badge">
            <strong>FAQ</strong>
            <span>Know before you trade</span>
          </div>
        </Reveal>
        <div>
          <Reveal as="span" className="eyebrow">
            FAQ
          </Reveal>
          <ScrollFill text="Questions Worth Asking First" />
          <div className="faq-list">
            {FAQS.map((item, i) => (
              <Reveal key={item.q} delay={i * 150} className={`acc-item ${open === i ? "open" : ""}`}>
                <button className="acc-head" onClick={() => setOpen(open === i ? null : i)}>
                  {item.q}
                  <span className="acc-icon" />
                </button>
                <div className="acc-body">
                  <p>{item.a}</p>
                </div>
              </Reveal>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
