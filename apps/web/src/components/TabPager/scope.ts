import { createContext, useContext, type RefObject } from "react";

/**
 * Which screen a page is drawn in. The tab screens are all mounted at once,
 * each in its own pane, so "the page header" and "the page's scroll" are per
 * pane there; everywhere else there is one page and the window scrolls.
 */
export interface Screen {
  /** Key of this screen's header in headerStore */
  header: string;
  /** The element that scrolls the page; null when the window does */
  scroller: RefObject<HTMLElement | null> | null;
}

export const PAGE_SCREEN: Screen = { header: "page", scroller: null };
export const ScreenContext = createContext<Screen>(PAGE_SCREEN);
export const useScreen = () => useContext(ScreenContext);
