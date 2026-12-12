import { Reveal, ScrollFill } from "./Common";

const POSTS = [
  { tag: "Momentum Investing", title: "Momentum investing: following strength", text: "Instead of guessing the bottom, you rank stocks by how strongly they have been moving, hold the leaders and replace the ones that fall behind.", art: "art-n1" },
  { tag: "Backtesting", title: "Is your backtest telling the truth?", text: "A smooth curve can hide a thin story. Count the trades, add the charges and remove the best month. Does the idea still stand?", art: "art-n2" },
  { tag: "Crypto", title: "Crypto never sleeps. You should.", text: "Prices can swing sharply at 3 a.m. Decide your stop loss and position size before the strategy goes live, not during the swing.", art: "art-n3" },
];

export default function NewsSection() {
  return (
    <section className="section news alt-bg" id="news">
      <div className="container">
        <div className="section-head center">
          <Reveal as="span" className="eyebrow">
            Learn
          </Reveal>
          <ScrollFill text="Learn The Basics" />
        </div>
        <div className="grid-3">
          {POSTS.map((post, i) => (
            <Reveal key={post.title} as="article" delay={150 + i * 150} className="news-card">
              <div className="news-img">
                <div className={`art ${post.art}`} />
              </div>
              <div className="news-body">
                <span className="tag">{post.tag}</span>
                <h3>{post.title}</h3>
                <p>{post.text}</p>
              </div>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}
