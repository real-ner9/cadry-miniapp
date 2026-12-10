import { create } from "zustand";
import { forgetAiSearch } from "@/lib/aiSearchMemory";

interface AISearchState {
  /** Which tab of the home screen is open; here rather than in the page so a swipe can change it */
  mode: "ai" | "people";
  setMode: (mode: "ai" | "people") => void;
  query: string;
  text: string;
  /** What is typed on the people tab */
  peopleQuery: string;
  setPeopleQuery: (q: string) => void;
  expandedUserId: string | null;
  vacancyId: string | null;
  submittedVacancyId: string | null;
  searchNonce: number;
  setQuery: (q: string) => void;
  setText: (t: string) => void;
  setExpandedUserId: (id: string | null) => void;
  setVacancyId: (id: string | null) => void;
  submitSearch: (text: string) => void;
  clear: () => void;
}

export const useAISearchStore = create<AISearchState>((set) => ({
  mode: "ai",
  setMode: (mode) => set({ mode }),
  query: "",
  text: "",
  peopleQuery: "",
  setPeopleQuery: (peopleQuery) => set({ peopleQuery }),
  expandedUserId: null,
  vacancyId: null,
  submittedVacancyId: null,
  searchNonce: 0,
  setQuery: (query) => set({ query }),
  submitSearch: (text) => set((s) => ({
    query: text,
    submittedVacancyId: s.vacancyId,
    searchNonce: s.searchNonce + 1,
  })),
  setText: (text) => set({ text }),
  setExpandedUserId: (expandedUserId) => set({ expandedUserId }),
  setVacancyId: (vacancyId) => set({ vacancyId }),
  clear: () => {
    forgetAiSearch();
    set({ query: "", text: "", expandedUserId: null, vacancyId: null, submittedVacancyId: null, searchNonce: 0 });
  },
}));
