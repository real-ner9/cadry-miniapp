import { useEffect } from "react";
import type { Vacancy } from "@cadry/types";
import { useApiQuery } from "@/hooks/useApiQuery";
import { queryKeys } from "@/lib/queryKeys";
import { useAuthStore } from "@/stores/authStore";

/** The signed-in employer's vacancies (shared by the sidebar, the list and search) */
export function useMyVacancies() {
  const userId = useAuthStore((s) => s.user!.id);
  return useApiQuery<Vacancy[]>(
    [...queryKeys.vacancies.all, "mine", userId],
    `/vacancies?userId=${userId}`,
  );
}

/**
 * ↑/↓ (or j/k) walk a list of candidates, Esc closes the open one. Typing in a
 * field is left alone. Rows carry data-row-id so the new one scrolls into view.
 */
export function useListKeys(
  ids: string[],
  selectedId: string | null,
  select: (id: string | null) => void,
) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable='true']"))
        return;
      if (e.key === "Escape") {
        if (selectedId) select(null);
        return;
      }
      const step =
        e.key === "ArrowDown" || e.key === "j"
          ? 1
          : e.key === "ArrowUp" || e.key === "k"
            ? -1
            : 0;
      if (!step || ids.length === 0) return;
      e.preventDefault();
      const index = selectedId ? ids.indexOf(selectedId) : -1;
      const next = ids[Math.min(ids.length - 1, Math.max(0, index + step))];
      select(next);
      // Focus follows the selection, so the row ring and the open panel agree
      document
        .querySelector<HTMLElement>(`[data-row-id="${CSS.escape(next)}"]`)
        ?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [ids, selectedId, select]);
}
