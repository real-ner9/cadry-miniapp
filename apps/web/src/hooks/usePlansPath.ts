import { useLocation } from "react-router-dom";

/** The plans page of the surface we're on: the employer workspace has its own under /hr */
export function usePlansPath() {
  const { pathname } = useLocation();
  return pathname === "/hr" || pathname.startsWith("/hr/")
    ? "/hr/plans"
    : "/plans";
}
