import { useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { isPlanLimitError } from "@/lib/api";
import { usePlansPath } from "./usePlansPath";

/** Returns a handler that sends the user to the plans page when an API call hit a plan limit; true if it did. */
export function useUpgradeRedirect() {
  const navigate = useNavigate();
  const plansPath = usePlansPath();
  return useCallback(
    (err: unknown) => {
      if (!isPlanLimitError(err)) return false;
      navigate(`${plansPath}?limit=1`);
      return true;
    },
    [navigate, plansPath],
  );
}
