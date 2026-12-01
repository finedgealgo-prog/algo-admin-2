import { useState, type FormEvent } from "react";
import { ParallaxLayer, Reveal, ScrollFill } from "./Common";

export default function CtaSection() {
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");

  const subscribe = (e: FormEvent) => {
    e.preventDefault();
    setMessage("Thanks for subscribing! 🎉");
    setEmail("");
  };

  return (
    <section className="cta" id="contact">
      <ParallaxLayer factor={0.25} className="cta-bg" />
      <div className="container cta-inner">
        <ScrollFill text="Ready To Grow? Subscribe For Weekly Insights" />
        <Reveal as="form" delay={300} className="newsletter" onSubmit={subscribe}>
          <input type="email" placeholder="Enter your email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          <button type="submit" className="btn btn-primary">
            <span>Subscribe</span>
          </button>
        </Reveal>
        <p className="form-msg">{message}</p>
      </div>
    </section>
  );
}
