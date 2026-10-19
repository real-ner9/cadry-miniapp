import { useEffect, type DependencyList } from "react";
import { useHeaderStore } from "@/stores/headerStore";
import type { PageHeaderConfig } from "@/stores/headerStore";

export function useHeader(config: PageHeaderConfig, deps: DependencyList) {
  const setPageHeader = useHeaderStore((s) => s.setPageHeader);
  const clearPageHeader = useHeaderStore((s) => s.clearPageHeader);

  useEffect(() => {
    setPageHeader(config);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  useEffect(() => () => clearPageHeader(), [clearPageHeader]);
}
