import { Reveal, ScrollFill } from "./Common";

const POSTS = [
  { day: "12", month: "Nov", tag: "Strategy", title: "5 Planning Mistakes That Slow Down Growth", art: "art-n1" },
  { day: "04", month: "Nov", tag: "Technology", title: "How Automation Cuts Operating Costs by 30%", art: "art-n2" },
  { day: "28", month: "Oct", tag: "Finance", title: "A Simple Framework for Smarter Budgets", art: "art-n3" },
];

export default function NewsSection() {
  return (
    <section className="section news alt-bg" id="news">
      <div className="container">
        <div className="section-head center">
          <Reveal as="span" className="sub-title">
            Latest News
          </Reveal>
          <ScrollFill text="Insights From Our Experts" />
        </div>
        <div className="grid-3">
          {POSTS.map((post, i) => (
            <Reveal key={post.title} as="article" delay={150 + i * 150} className="news-card">
              <div className="news-img">
                <div className={`art ${post.art}`} />
                <span className="date">
                  <strong>{post.day}</strong>
                  {post.month}
                </span>
              </div>
              <div className="news-body">
                <span className="tag">{post.tag}</span>
                <h3>
                  <a href="#">{post.title}</a>
                </h3>
                <a href="#" className="link-arrow">
                  Read More <span>→</span>
                </a>
              </div>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}
