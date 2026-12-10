import type { SearchResponse } from "@cadry/types";

/**
 * The last AI search, kept on the device: an AI search is metered, so its
 * answer is not thrown away when the mini app is closed and opened again.
 * One search per account, for a day; a new search replaces it, "clear" drops it.
 */
export interface SavedAiSearch {
  userId: string;
  query: string;
  vacancyId: string | null;
  at: number;
  data: SearchResponse;
}

const KEY = "cadry:aiSearch";
const KEEP_MS = 24 * 60 * 60 * 1000;

export function saveAiSearch(search: Omit<SavedAiSearch, "at">) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...search, at: Date.now() }));
  } catch {
    // No room or no storage: the search just is not kept
  }
}

export function loadAiSearch(userId: string): SavedAiSearch | null {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "null") as SavedAiSearch | null;
    if (!saved || saved.userId !== userId || Date.now() - saved.at > KEEP_MS || !Array.isArray(saved.data?.results)) return null;
    return saved;
  } catch {
    return null;
  }
}

export function forgetAiSearch() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // Nothing to forget
  }
}
