import type { User, UserSummary } from "./user";

export interface SearchQuery {
  query: string;
  filters?: SearchFilters;
  /** Score candidates against one of the viewer's vacancies */
  vacancyId?: string;
}

export interface SearchFilters {
  skills?: string[];
  location?: string;
  experienceMin?: number;
  experienceMax?: number;
  availability?: string[];
}

export interface SearchResult {
  userId: string;
  score: number;
  matchReason: string;
  user: User;
}

export interface SearchResponse {
  results: SearchResult[];
  query: string;
  totalUsers: number;
  searchTimeMs: number;
}

// People search (keyword)
export type PeopleSearchResult = UserSummary;

export interface PeopleSearchResponse {
  users: PeopleSearchResult[];
  total: number;
}
