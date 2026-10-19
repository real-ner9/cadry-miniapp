import { QueryClient } from "@tanstack/react-query";

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 5 * 60 * 1000, // 5 min — cached data shown instantly, background refetch after
      gcTime: 30 * 60 * 1000, // 30 min — cache garbage-collected after no usage
      refetchOnWindowFocus: false,
      retry: 1,
    },
  },
});
