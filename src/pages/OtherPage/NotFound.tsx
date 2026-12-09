import { Link } from "react-router";
import PageMeta from "../../components/common/PageMeta";

export default function NotFound() {
  return (
    <>
      <PageMeta title="Page not found | FinEdgeAlgo" description="The page you are looking for does not exist." />
      <div className="flex min-h-screen flex-col items-center justify-center gap-6 p-6 text-center">
        <h1 className="text-6xl font-bold text-gray-800 dark:text-white/90">404</h1>
        <p className="text-gray-600 dark:text-gray-400">We can't seem to find the page you are looking for.</p>
        <Link to="/" className="rounded-full bg-[#05a4bf] px-6 py-3 font-medium text-white hover:bg-[#04889e]">
          Back to Home Page
        </Link>
      </div>
    </>
  );
}
