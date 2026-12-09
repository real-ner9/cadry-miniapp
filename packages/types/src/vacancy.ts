import type { UserSummary } from "./user.js";

export type VacancyType = "fulltime" | "parttime" | "contract" | "freelance";

/** Questions a vacancy may ask; candidates answer each with a video note in the bot */
export const MAX_VACANCY_QUESTIONS = 3;
export const MAX_QUESTION_LENGTH = 200;

export const VACANCY_FORMATS = ["remote", "office", "hybrid"] as const;
export type VacancyFormat = (typeof VACANCY_FORMATS)[number];
export const VACANCY_GRADES = ["junior", "middle", "senior", "lead"] as const;
export type VacancyGrade = (typeof VACANCY_GRADES)[number];
export const VACANCY_CURRENCIES = ["RUB", "USD", "EUR", "USDT"] as const;
export type VacancyCurrency = (typeof VACANCY_CURRENCIES)[number];
export const MAX_VACANCY_SKILLS = 12;

export type ApplicationStatus = "interview" | "submitted";

export interface InterviewAnswer {
  questionIndex: number;
  question: string;
  videoUrl: string;
  thumbUrl: string | null;
  duration: number;
  /** Speech-to-text; null while pending or when transcription is off */
  transcript: string | null;
}

export interface Vacancy {
  id: string;
  userId: string;
  title: string;
  description: string;
  type: VacancyType;
  location: string;
  applicationCount: number;
  questions: string[];
  createdAt: string;
  /** Pay per month as the vacancy states it; null when it doesn't */
  salaryFrom: number | null;
  salaryTo: number | null;
  currency: VacancyCurrency | null;
  format: VacancyFormat | null;
  grade: VacancyGrade | null;
  skills: string[];
}

/** The same facts where "not stated" is 0 / "": what the dialog returns and the forms send */
export interface VacancyFacts {
  salaryFrom: number;
  salaryTo: number;
  currency: VacancyCurrency | "";
  format: VacancyFormat | "";
  grade: VacancyGrade | "";
  skills: string[];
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
  /** Viewer's application: answering questions in the bot, or sent */
  applicationStatus?: ApplicationStatus | null;
}

/** POST /vacancies/:id/apply result */
export interface ApplyResult {
  applied: boolean;
  applicationCount: number;
  /** Set when the vacancy has questions: the bot is asking them now */
  interview?: { botUrl: string | null; questions: number };
}

export interface VacancyApplicant {
  userId: string;
  score: number;
  matchReason: string;
  /** True when Claude scored this applicant (applicant scoring feature) */
  aiScored: boolean;
  appliedAt: string;
  answers: InterviewAnswer[];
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
  questions?: string[];
  salaryFrom?: number | null;
  salaryTo?: number | null;
  currency?: VacancyCurrency | "" | null;
  format?: VacancyFormat | "" | null;
  grade?: VacancyGrade | "" | null;
  skills?: string[];
}

/** PATCH /vacancies/:id — only the fields sent change */
export type UpdateVacancyPayload = Partial<CreateVacancyPayload>;
