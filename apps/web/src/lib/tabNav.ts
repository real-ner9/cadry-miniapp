/** The tab bar, left to right; each is a screen of the pager (components/TabPager) */
export const NAV_PATHS = ["/", "/jobs", "/shortlist", "/profile"] as const;

/** Which item of the tab bar the path belongs to, -1 when none */
export function navIndex(pathname: string): number {
  if (pathname === "/") return 0;
  return NAV_PATHS.findIndex((p, i) => i > 0 && (pathname === p || pathname.startsWith(p + "/")));
}

/** The path is a tab screen itself, not a page inside one */
export const isTabPath = (pathname: string) => (NAV_PATHS as readonly string[]).includes(pathname);
