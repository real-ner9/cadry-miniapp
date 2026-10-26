import type { User, UserSummary } from "./user.js";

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

/** Extra AI notes on a match, on plans with detailed reasons */
export interface MatchDetails {
  risks: string;
  askAbout: string;
}

export interface SearchResult {
  userId: string;
  score: number;
  matchReason: string;
  details?: MatchDetails;
  user: User;
}

export interface SearchResponse {
  results: SearchResult[];
  query: string;
  totalUsers: number;
  searchTimeMs: number;
  /** "ai" when Claude ranked the results, "keyword" otherwise */
  ranking: "ai" | "keyword";
  /** The viewer hit the plan's daily AI search cap; results are keyword-ranked */
  aiLimitReached?: boolean;
}

// People search (keyword)
export type PeopleSearchResult = UserSummary;

export interface PeopleSearchResponse {
  users: PeopleSearchResult[];
  total: number;
}
