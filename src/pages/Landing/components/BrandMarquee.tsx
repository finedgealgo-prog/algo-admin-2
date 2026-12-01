import { Fragment } from "react";

const BRANDS = ["Quantix", "Lumora", "Vertex", "Orbitly", "Zenpath", "Cloudnest"];

export default function BrandMarquee() {
  // Two copies so the -50% loop is seamless
  const items = [...BRANDS, ...BRANDS];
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
