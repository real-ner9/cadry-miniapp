import { useQuery } from "@tanstack/react-query";
import type { BillingStatus, PlanFeature } from "@cadry/types";
import { planHas } from "@cadry/types";
import { apiFetch } from "@/lib/api";
import { queryKeys } from "@/lib/queryKeys";

export function useBilling() {
  return useQuery({
    queryKey: queryKeys.billing,
    queryFn: () => apiFetch<{ success: boolean; data: BillingStatus }>("/billing").then((r) => r.data),
    staleTime: 30 * 1000,
  });
}

/** The viewer's plan and whether it unlocks a feature; free until billing loads. */
export function usePlan() {
  const { data } = useBilling();
  const plan = data?.plan ?? "free";
  return { plan, billing: data, has: (feature: PlanFeature) => planHas(plan, feature) };
}
