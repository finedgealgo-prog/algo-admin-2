import { ArrowButton, Avatars, Counter, Reveal, SpeedLayer, TextAnim } from "./Common";

export default function AboutSection() {
  return (
    <section className="about2" id="about">
      <div className="container">
        <div className="about2-top">
          <Reveal anim="wow-up" delay={300} className="about2-count">
            <span className="pill-title">Consulting Agency</span>
            <h2>
              <Counter target={25} />
              <sup>+</sup>
            </h2>
            <h3>Years of consulting experience.</h3>
          </Reveal>
          <div className="about2-content">
            <TextAnim text="Empowering Businesses With Smart Strategies That Drive Lasting Growth." />
            <Reveal as="p" anim="wow-up" delay={300}>
              We combine research, strategy and technology to help companies spot opportunities, reduce risk and grow with
              confidence. From first workshop to final launch, our team stays focused on results you can measure.
            </Reveal>
            <ArrowButton href="#contact" label="More About Us" delay={500} />
          </div>
        </div>
        <div className="about2-image">
          <SpeedLayer speed={0.8} className="art art-wide" />
          <div className="about2-info">
            <Avatars />
            <h5>More than 25K client reviews</h5>
          </div>
        </div>
      </div>
    </section>
  );
}
