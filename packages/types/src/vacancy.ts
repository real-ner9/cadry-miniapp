import type { UserSummary } from "./user";

export type VacancyType = "fulltime" | "parttime" | "contract" | "freelance";

export interface Vacancy {
  id: string;
  userId: string;
  title: string;
  description: string;
  type: VacancyType;
  location: string;
  applicationCount: number;
  createdAt: string;
}

export interface VacancyAuthor {
  id: string;
  name: string | null;
  tgUsername: string | null;
  thumbnailUrl: string | null;
  videoNoteThumbUrl: string | null;
  title: string;
}

export interface VacancyDetail extends Vacancy {
  author: VacancyAuthor;
  applied?: boolean;
}

export interface VacancyApplicant {
  userId: string;
  score: number;
  matchReason: string;
  /** True when Claude scored this applicant (applicant scoring feature) */
  aiScored: boolean;
  appliedAt: string;
  user: UserSummary & { experience: number; availability: string };
}

export interface VacancySearchResult extends Vacancy {
  author: VacancyAuthor;
}

export interface VacancySearchResponse {
  vacancies: VacancySearchResult[];
  total: number;
}

export interface CreateVacancyPayload {
  title: string;
  description: string;
  type?: VacancyType;
  location?: string;
}
