import { useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { isPlanLimitError } from "@/lib/api";

/** Returns a handler that sends the user to /plans when an API call hit a plan limit; true if it did. */
export function useUpgradeRedirect() {
  const navigate = useNavigate();
  return useCallback(
    (err: unknown) => {
      if (!isPlanLimitError(err)) return false;
      navigate("/plans?limit=1");
      return true;
    },
    [navigate],
  );
}
