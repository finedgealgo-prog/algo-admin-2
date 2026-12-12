import { useCallback, useEffect, useMemo, useState, type MouseEvent } from "react";
import PageMeta from "../../components/common/PageMeta";
import { useSmoothScroll } from "./hooks";
import { LandingContext } from "./LandingContext";
import AboutSection from "./components/AboutSection";
import AudienceSection from "./components/AudienceSection";
import BackToTop from "./components/BackToTop";
import BrandMarquee from "./components/BrandMarquee";
import ChooseSection from "./components/ChooseSection";
import CtaSection from "./components/CtaSection";
import CustomCursor from "./components/CustomCursor";
import FaqSection from "./components/FaqSection";
import HeroSection from "./components/HeroSection";
import LandingFooter from "./components/LandingFooter";
import LandingHeader from "./components/LandingHeader";
import LiveTradingSection from "./components/LiveTradingSection";
import NewsSection from "./components/NewsSection";
import PortfolioSection from "./components/PortfolioSection";
import Preloader from "./components/Preloader";
import PricingSection from "./components/PricingSection";
import ServicesSection from "./components/ServicesSection";
import TestimonialsSection from "./components/TestimonialsSection";
import VideoModal from "./components/VideoModal";
import "./Landing.css";

type LoadPhase = "loading" | "leaving" | "gone";

export default function Landing() {
  const [phase, setPhase] = useState<LoadPhase>("loading");
  const [menuOpen, setMenuOpen] = useState(false);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [cursorActive, setCursorActive] = useState(false);
  const ready = phase !== "loading";

  // Preloader: hold briefly after the page has loaded, wipe up (1s), then unmount
  useEffect(() => {
    let leave: ReturnType<typeof setTimeout>;
    const start = () => {
      leave = setTimeout(() => setPhase("leaving"), 900);
    };
    if (document.readyState === "complete") start();
    else window.addEventListener("load", start, { once: true });
    const fallback = setTimeout(() => setPhase((p) => (p === "loading" ? "leaving" : p)), 4000);
    return () => {
      clearTimeout(leave);
      clearTimeout(fallback);
      window.removeEventListener("load", start);
    };
  }, []);

  useEffect(() => {
    if (phase !== "leaving") return;
    const t = setTimeout(() => setPhase("gone"), 1000);
    return () => clearTimeout(t);
  }, [phase]);

  // No page scrolling behind the preloader
  useEffect(() => {
    if (ready) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [ready]);

  const scrollTo = useSmoothScroll(() => !ready || menuOpen || videoUrl !== null);

  // Escape closes whichever overlay is open
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setVideoUrl(null);
      setMenuOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  // In-page anchor links glide through the smooth scroller, stopping below the sticky header
  const onClick = (e: MouseEvent<HTMLDivElement>) => {
    const a = (e.target as Element).closest('a[href^="#"]');
    const id = a?.getAttribute("href");
    const el = id && id.length > 1 ? document.querySelector(id) : null;
    if (!el) return;
    e.preventDefault();
    scrollTo(el.getBoundingClientRect().top + window.scrollY - 80);
  };

  const openVideo = useCallback((url: string) => setVideoUrl(url), []);
  const context = useMemo(() => ({ ready, scrollTo, openVideo }), [ready, scrollTo, openVideo]);

  return (
    <LandingContext.Provider value={context}>
      <PageMeta title="FinEdgeAlgo – Algo Trading for Indian Markets and Crypto" description="Configure strategies, backtest them on historical data and automate your own rules for Indian index options and crypto. Trading involves risk." />
      <div
        className={`landing-page ${menuOpen ? "menu-open" : ""} ${cursorActive ? "has-cursor" : ""}`}
        onClick={onClick}
      >
        {phase !== "gone" && <Preloader done={phase === "leaving"} />}
        <CustomCursor onActiveChange={setCursorActive} />
        <LandingHeader menuOpen={menuOpen} setMenuOpen={setMenuOpen} />

        <main>
          <HeroSection />
          <BrandMarquee />
          <ServicesSection />
          <LiveTradingSection />
          <AboutSection />
          <ChooseSection />
          <PortfolioSection />
          <AudienceSection />
          <TestimonialsSection />
          <FaqSection />
          <PricingSection />
          <NewsSection />
          <CtaSection />
        </main>

        <LandingFooter />
        <BackToTop />
        <VideoModal url={videoUrl} onClose={() => setVideoUrl(null)} />
      </div>
    </LandingContext.Provider>
  );
}
