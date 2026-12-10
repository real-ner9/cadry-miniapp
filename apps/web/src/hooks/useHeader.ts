import { useEffect, type DependencyList } from "react";
import { useHeaderStore } from "@/stores/headerStore";
import type { PageHeaderConfig } from "@/stores/headerStore";
import { useScreen } from "@/components/TabPager/scope";

/** Sets the top bar of the screen the page is drawn in (MobileHeader renders it). */
export function useHeader(config: PageHeaderConfig, deps: DependencyList) {
  const setPageHeader = useHeaderStore((s) => s.setPageHeader);
  const clearPageHeader = useHeaderStore((s) => s.clearPageHeader);
  const screen = useScreen().header;

  useEffect(() => {
    setPageHeader(screen, config);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [screen, ...deps]);

  useEffect(() => () => clearPageHeader(screen), [clearPageHeader, screen]);
}
