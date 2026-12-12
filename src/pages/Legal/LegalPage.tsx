import { useEffect } from "react";
import { Link } from "react-router";
import BrandLogo from "../../components/common/BrandLogo";
import PageMeta from "../../components/common/PageMeta";
import { LAST_UPDATED, SUPPORT_EMAIL, type LegalDoc } from "./legalContent";

export default function LegalPage({ doc }: { doc: LegalDoc }) {
  useEffect(() => window.scrollTo(0, 0), [doc]);

  return (
    <>
      <PageMeta title={`${doc.title} | FinEdgeAlgo`} description={doc.intro} />
      <div className="min-h-screen bg-card text-body">
        <div className="mx-auto max-w-3xl px-5 py-10">
          <Link to="/" aria-label="FinEdgeAlgo home" className="inline-block">
            <BrandLogo className="h-14 w-auto" />
          </Link>
          <h1 className="mt-8 font-heading text-3xl font-bold text-heading">{doc.title}</h1>
          <p className="mt-2 text-sm text-muted">Last updated: {LAST_UPDATED}</p>
          <p className="mt-5 leading-relaxed">{doc.intro}</p>

          {doc.sections.map((s) => (
            <section key={s.heading} className="mt-8">
              <h2 className="font-heading text-xl font-semibold text-heading">{s.heading}</h2>
              {s.text?.map((t) => (
                <p key={t} className="mt-3 leading-relaxed">{t}</p>
              ))}
              {s.points && (
                <ul className="mt-3 list-disc space-y-2 pl-5 leading-relaxed">
                  {s.points.map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
              )}
            </section>
          ))}

          <section className="mt-8 border-t border-border pt-6">
            <h2 className="font-heading text-xl font-semibold text-heading">Contact us</h2>
            <p className="mt-3">
              <a href={`mailto:${SUPPORT_EMAIL}`} className="text-primary">{SUPPORT_EMAIL}</a>
            </p>
          </section>

          <nav className="mt-8 flex flex-wrap gap-5 text-sm">
            <Link to="/" className="text-primary">Home</Link>
            <Link to="/privacy-policy" className="text-primary">Privacy Policy</Link>
            <Link to="/terms" className="text-primary">Terms of Service</Link>
            <Link to="/refund-policy" className="text-primary">Refund Policy</Link>
          </nav>
        </div>
      </div>
    </>
  );
}
