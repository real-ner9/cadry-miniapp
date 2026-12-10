import { useCallback } from "react";
import { isPlanLimitError } from "@/lib/api";
import { useOpenPlans } from "./useOpenPlans";

/** Returns a handler that shows the plans when an API call hit a plan limit; true if it did. */
export function useUpgradeRedirect() {
  const openPlans = useOpenPlans();
  return useCallback(
    (err: unknown) => {
      if (!isPlanLimitError(err)) return false;
      openPlans({ limit: true });
      return true;
    },
    [openPlans],
  );
}
