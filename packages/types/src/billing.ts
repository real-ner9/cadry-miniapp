import type { VacancyFacts } from "./vacancy.js";
export type Plan = "free" | "pro" | "max";

export const PLANS = ["free", "pro", "max"] as const;

/** Paid features a plan unlocks; the UI locks them and the API enforces them. */
export type PlanFeature =
  | "detailedReasons"
  | "applicantScoring"
  | "savedSearches"
  | "profileViewers"
  | "deepAnalysis"
  | "compare";

/** Metered AI actions, counted per user per UTC day */
export type AiUsageKind = "search" | "analysis" | "compare" | "vacancyDraft" | "profileReview";

export interface PlanLimits {
  /** Daily caps per metered action; 0 = not available on this plan */
  daily: Record<AiUsageKind, number>;
  vacancies: number;
  /** null = unlimited */
  shortlist: number | null;
  savedSearches: number;
  /** Contact requests a day to people who have not applied to the sender's vacancies */
  contactRequests: number;
  features: PlanFeature[];
  /** Price for 30 days in Telegram Stars; 0 for free */
  priceStars: number;
}

export const PLAN_LIMITS: Record<Plan, PlanLimits> = {
  free: {
    daily: { search: 5, analysis: 0, compare: 0, vacancyDraft: 3, profileReview: 1 },
    vacancies: 1,
    shortlist: 20,
    savedSearches: 0,
    contactRequests: 5,
    features: [],
    priceStars: 0,
  },
  pro: {
    daily: { search: 100, analysis: 0, compare: 0, vacancyDraft: 15, profileReview: 5 },
    vacancies: 5,
    shortlist: null,
    savedSearches: 5,
    contactRequests: 40,
    features: ["detailedReasons", "applicantScoring", "savedSearches", "profileViewers"],
    priceStars: 750,
  },
  max: {
    daily: { search: 300, analysis: 30, compare: 15, vacancyDraft: 30, profileReview: 10 },
    vacancies: 20,
    shortlist: null,
    savedSearches: 20,
    contactRequests: 150,
    features: [
      "detailedReasons",
      "applicantScoring",
      "savedSearches",
      "profileViewers",
      "deepAnalysis",
      "compare",
    ],
    priceStars: 2000,
  },
};

export function planHas(plan: Plan, feature: PlanFeature): boolean {
  return PLAN_LIMITS[plan].features.includes(feature);
}

export interface BillingStatus {
  plan: Plan;
  /** ISO date the paid plan runs until; null on free */
  planUntil: string | null;
  usage: Record<AiUsageKind, number>;
  limits: PlanLimits;
  counts: { vacancies: number; shortlist: number; savedSearches: number };
  /** Payments are only possible when the bot is running */
  paymentsEnabled: boolean;
  /** Only for an admin: what any plan costs them, in Stars (to go through a real purchase for next to nothing) */
  adminPriceStars?: number;
}

/** Error code the API returns (403) when an action needs a higher plan or a limit is reached */
export const PLAN_LIMIT_ERROR = "plan_limit";

export interface SavedSearch {
  id: string;
  query: string;
  vacancyId: string | null;
  vacancyTitle: string | null;
  createdAt: string;
  lastCheckedAt: string;
  /** Matches already sent to the bot chat */
  notifiedCount: number;
}

export interface CandidateAnalysis {
  summary: string;
  fitScore: number;
  strengths: string[];
  risks: string[];
  /** Places where the profile, resume and stated experience disagree */
  inconsistencies: string[];
  interviewQuestions: string[];
  verdict: string;
}

export interface CompareResult {
  ranking: { userId: string; rank: number; summary: string }[];
  recommendation: string;
}

export interface VacancyDraft extends VacancyFacts {
  title: string;
  description: string;
  type: "fulltime" | "parttime" | "contract" | "freelance";
  location: string;
  /** Up to MAX_VACANCY_QUESTIONS video questions for applicants */
  questions: string[];
}


/** One line of the vacancy dialog (POST /ai/vacancy-chat) */
export interface VacancyChatMessage {
  role: "user" | "assistant";
  content: string;
}

/** The assistant's answer: a line for the recruiter and, once written, the whole vacancy */
export interface VacancyChatTurn {
  reply: string;
  draft: VacancyDraft | null;
  /** Send it back with the next message: one dialog is one use of the daily limit */
  session: string;
}

export interface ProfileReview {
  score: number;
  summary: string;
  strengths: string[];
  improvements: string[];
}

/** What a resume says about its owner, to prefill the profile form; "" / 0 when it doesn't say */
export interface ResumeProfile {
  name: string;
  title: string;
  location: string;
  experience: number;
  skills: string[];
  bio: string;
}

export interface ProfileViewsSummary {
  /** Unique viewers over the last 30 days */
  views30d: number;
  shortlistedBy: number;
  /** Who viewed: only with the profileViewers feature */
  viewers: { id: string; name: string | null; tgUsername: string | null; title: string; thumbnailUrl: string | null; viewedAt: string }[] | null;
}
