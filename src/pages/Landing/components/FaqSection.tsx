import { useState } from "react";
import { Reveal, ScrollFill } from "./Common";

const FAQS = [
  {
    q: "How do we start working together?",
    a: "Book a free discovery call. We'll understand your goals, then send a tailored proposal within three business days.",
  },
  { q: "What industries do you work with?", a: "Retail, fintech, healthcare, manufacturing, SaaS and more – 18 industries so far." },
  {
    q: "How long does a typical project take?",
    a: "Most strategy engagements run 4–8 weeks. Technology builds depend on scope; we share a timeline upfront.",
  },
  {
    q: "Do you offer ongoing support?",
    a: "Yes. Our retainer plans include monthly reviews, priority support and continuous improvements.",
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
            <strong>24/7</strong>
            <span>Expert support</span>
          </div>
        </Reveal>
        <div>
          <Reveal as="span" className="sub-title">
            FAQ
          </Reveal>
          <ScrollFill text="Frequently Asked Questions" />
          <div className="accordion">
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
