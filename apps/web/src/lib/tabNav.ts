/** The tab bar, left to right; each is a screen of the pager (components/TabPager) */
export const NAV_PATHS = ["/", "/jobs", "/shortlist", "/profile"] as const;

/** Which item of the tab bar the path belongs to, -1 when none */
export function navIndex(pathname: string): number {
  if (pathname === "/") return 0;
  return NAV_PATHS.findIndex((p, i) => i > 0 && (pathname === p || pathname.startsWith(p + "/")));
}

/** Pages that belong to a tab wherever they were opened from, for when nothing says where that was (a direct link) */
const HOME_OF: [prefix: string, tab: number][] = [
  ["/vacancy", 1],
  ["/requests", 3],
  ["/plans", 3],
];

/** The tab to light for a page inside one that was opened by its address */
export function guessTab(pathname: string): number {
  const own = navIndex(pathname);
  if (own >= 0) return own;
  return HOME_OF.find(([prefix]) => pathname === prefix || pathname.startsWith(prefix + "/"))?.[1] ?? 0;
}

/** The path is a tab screen itself, not a page inside one */
export const isTabPath = (pathname: string) => (NAV_PATHS as readonly string[]).includes(pathname);
