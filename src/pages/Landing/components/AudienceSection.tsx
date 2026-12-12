import { Reveal, ScrollFill } from "./Common";

const AUDIENCE = [
  { title: "Option traders", text: "You already have entry and exit rules and want them followed without watching the screen all day." },
  { title: "Momentum investors", text: "You like holding stocks that are rising and want a fixed method to pick and replace them." },
  { title: "Crypto traders", text: "The market runs day and night, and you want your stop loss watched while you are away." },
];

const WORDS = [
  { word: "Algo trading", meaning: "Software places trades using rules you decided earlier." },
  { word: "Backtest", meaning: "Checking how your strategy would have done on past market data." },
  { word: "Forward test", meaning: "Practising on today's market without using real money." },
  { word: "Stop loss", meaning: "The price at which you exit to limit your loss." },
  { word: "Trailing stop loss", meaning: "A stop loss that moves up as your trade gains." },
  { word: "Drawdown", meaning: "How much your money fell from its highest point." },
  { word: "Momentum investing", meaning: "Choosing stocks that have been rising strongly." },
  { word: "PnL", meaning: "Profit and loss: what you gained or lost." },
];

export default function AudienceSection() {
  return (
    <section className="section guide alt-bg" id="who">
      <div className="container">
        <div className="section-head center">
          <Reveal as="span" className="eyebrow">
            Who Is It For
          </Reveal>
          <ScrollFill text="Is This You?" />
        </div>
        <div className="grid-3">
          {AUDIENCE.map((a, i) => (
            <Reveal key={a.title} delay={i * 150} className="guide-card">
              <h3>{a.title}</h3>
              <p>{a.text}</p>
            </Reveal>
          ))}
        </div>
        <Reveal className="guide-card guide-words">
          <h3>Trading words, made simple</h3>
          <dl>
            {WORDS.map((w) => (
              <div key={w.word}>
                <dt>{w.word}</dt>
                <dd>{w.meaning}</dd>
              </div>
            ))}
          </dl>
        </Reveal>
      </div>
    </section>
  );
}
