import { createContext, useContext } from "react";

type LandingContextType = {
  /** False while the preloader is up; entrance animations wait for it. */
  ready: boolean;
  /** Glides the page to a y position through the smooth scroller. */
  scrollTo: (y: number) => void;
  openVideo: (url: string) => void;
};

export const LandingContext = createContext<LandingContextType | undefined>(undefined);

export const useLanding = () => {
  const context = useContext(LandingContext);
  if (context === undefined) {
    throw new Error("useLanding must be used within the Landing page");
  }
  return context;
};
