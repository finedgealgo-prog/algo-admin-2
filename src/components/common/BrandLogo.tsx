import logo from "../../assets/logo.png";
import logoDark from "../../assets/logo-dark.png";
import logoOnTeal from "../../assets/logo-on-teal.png";

// FinEdgeAlgo logo. logo-dark.png is the same artwork with the navy "FinEdge" / tagline made
// light, for dark backgrounds. tone="auto" follows the app theme (.dark on <html>);
// "light-bg" / "dark-bg" force one version for surfaces that don't change with the theme;
// "teal-bg" (logo-on-teal.png) also turns the teal "Algo" light blue so it shows on teal panels.
export default function BrandLogo({ className = "h-10 w-auto", tone = "auto" }: { className?: string; tone?: "auto" | "light-bg" | "dark-bg" | "teal-bg" }) {
  if (tone === "light-bg") return <img src={logo} alt="FinEdgeAlgo" className={className} />;
  if (tone === "teal-bg") return <img src={logoOnTeal} alt="FinEdgeAlgo" className={className} />;
  if (tone === "dark-bg") return <img src={logoDark} alt="FinEdgeAlgo" className={className} />;
  return (
    <>
      <img src={logo} alt="FinEdgeAlgo" className={`${className} dark:hidden`} />
      <img src={logoDark} alt="FinEdgeAlgo" className={`${className} hidden dark:block`} />
    </>
  );
}
