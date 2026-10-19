import { useMutation } from "@tanstack/react-query";
import type { User } from "@cadry/types";
import { queryClient } from "@/lib/queryClient";
import { queryKeys } from "@/lib/queryKeys";
import { apiFetch } from "@/lib/api";
import { useAuthStore } from "@/stores/authStore";

export interface ProfilePayload {
  name?: string;
  email?: string | null;
  title?: string;
  location?: string;
  bio?: string;
  experience?: number;
  availability?: string;
  skills?: string[];
  thumbnailUrl?: string | null;
  language?: "en" | "ru";
}

export function useUpdateProfile() {
  return useMutation({
    mutationFn: (payload: ProfilePayload) =>
      apiFetch<{ success: boolean; data: User }>("/me/profile", {
        method: "PUT",
        body: JSON.stringify(payload),
      }).then((r) => r.data),
    onSuccess: (user) => {
      useAuthStore.getState().updateUser(user);
      queryClient.setQueryData(queryKeys.profile.me(), user);
      queryClient.invalidateQueries({ queryKey: queryKeys.profile.all });
      queryClient.invalidateQueries({ queryKey: queryKeys.search.all });
    },
  });
}
