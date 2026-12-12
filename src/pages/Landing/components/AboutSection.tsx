import { ArrowButton, Counter, Reveal, SpeedLayer, TextAnim } from "./Common";

export default function AboutSection() {
  return (
    <section className="story" id="about">
      <div className="container">
        <div className="story-top">
          <Reveal anim="rise-up" delay={300} className="story-count">
            <span className="pill-title">Rules Before Rupees</span>
            <h2>
              <Counter target={3} />
            </h2>
            <h3>Steps: backtest, practise, go live.</h3>
          </Reveal>
          <div className="story-content">
            <TextAnim text="Your Best Decisions Happen Before The Market Opens." />
            <Reveal as="p" anim="rise-up" delay={300}>
              Anyone can sound calm on a Sunday. The trouble starts when the screen turns red. We do algo trading so the
              plan you made with a clear head is the plan that runs, whether it is NIFTY, BANKNIFTY and SENSEX options in
              India or BTC and ETH options in crypto. You write the rules. The software does not second-guess them.
            </Reveal>
            <ArrowButton href="#projects" label="Walk through it" delay={500} />
          </div>
        </div>
        <div className="story-image">
          <SpeedLayer speed={0.8} className="art art-wide" />
          <div className="story-info">
            <h5>Your rules. Your account. Your call.</h5>
          </div>
        </div>
      </div>
    </section>
  );
}
