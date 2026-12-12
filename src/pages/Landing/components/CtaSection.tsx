import { Link } from "react-router";
import { ParallaxLayer, Reveal, ScrollFill } from "./Common";

export default function CtaSection() {
  return (
    <section className="cta" id="contact">
      <ParallaxLayer factor={0.25} className="cta-bg" />
      <div className="container cta-inner">
        <ScrollFill text="Have A Strategy? Test It Today." />
        <Reveal delay={300} className="cta-actions">
          <Link to="/signup" className="btn btn-primary">
            <span>Start Testing</span>
          </Link>
        </Reveal>
        <p className="form-msg">Trading in securities and crypto carries risk of loss.</p>
      </div>
    </section>
  );
}
