import { useAISearchStore } from "@/stores/aiSearchStore";

/** The tab bar, left to right */
export const NAV_PATHS = ["/", "/jobs", "/shortlist", "/profile"] as const;

/** The screens in the order a sideways swipe walks them: the home screen's two tabs, then the rest of the tab bar */
export const STOPS = ["home:ai", "home:people", "/jobs", "/shortlist", "/profile"] as const;
export type Stop = (typeof STOPS)[number];

/** Which stop is on display, -1 on a page inside (a vacancy, someone's profile, settings) */
export function currentStop(pathname: string): number {
  const here = pathname === "/" ? `home:${useAISearchStore.getState().mode}` : pathname;
  return STOPS.indexOf(here as Stop);
}

/** Which item of the tab bar the path belongs to, -1 when none */
export function navIndex(pathname: string): number {
  if (pathname === "/") return 0;
  return NAV_PATHS.findIndex((p, i) => i > 0 && (pathname === p || pathname.startsWith(p + "/")));
}

/** Show a stop: the home tabs are a state of one page, the rest are routes. */
export function openStop(stop: Stop, pathname: string, navigate: (to: string) => void) {
  if (stop.startsWith("home:")) {
    useAISearchStore.getState().setMode(stop === "home:ai" ? "ai" : "people");
    if (pathname !== "/") navigate("/");
  } else {
    navigate(stop);
  }
}
