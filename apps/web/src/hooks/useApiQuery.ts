import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api";

export function useApiQuery<T>(
  queryKey: readonly unknown[],
  path: string,
  options?: { enabled?: boolean; staleTime?: number },
) {
  return useQuery({
    queryKey,
    queryFn: () => apiFetch<{ success: boolean; data: T }>(path).then((r) => r.data),
    enabled: !!path && (options?.enabled ?? true),
    staleTime: options?.staleTime,
  });
}
