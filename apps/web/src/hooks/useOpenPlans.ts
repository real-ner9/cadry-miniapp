import { useCallback } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { usePlansSheet } from "@/stores/plansSheetStore";

/**
 * Returns the function that shows the plans: a sheet over the current screen
 * in the mini app, the workspace's own page under /hr. Use it for every lock,
 * limit and "upgrade" link instead of navigating to a path.
 */
export function useOpenPlans() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const inWorkspace = pathname === "/hr" || pathname.startsWith("/hr/");
  return useCallback(
    (options?: { limit?: boolean }) => {
      if (inWorkspace) navigate(options?.limit ? "/hr/plans?limit=1" : "/hr/plans");
      else usePlansSheet.getState().openSheet(options);
    },
    [inWorkspace, navigate],
  );
}
