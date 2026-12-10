import { create } from "zustand";
import { NO_FILTERS, type VacancyFilters } from "@/hooks/useVacancySearch";

interface JobsSearchState {
  query: string;
  filters: VacancyFilters;
  setQuery: (query: string) => void;
  setFilters: (filters: VacancyFilters) => void;
}

/** What is typed and filtered on the jobs screen: kept here so it is still there after a look into a vacancy */
export const useJobsSearch = create<JobsSearchState>((set) => ({
  query: "",
  filters: NO_FILTERS,
  setQuery: (query) => set({ query }),
  setFilters: (filters) => set({ filters }),
}));
