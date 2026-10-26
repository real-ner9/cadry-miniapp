import type { ShortlistStage } from "./shortlist.js";

export type Language = "en" | "ru";

export interface User {
  id: string;
  telegramId: string;
  tgUsername: string | null;
  tgFirstName: string;
  tgLastName: string | null;
  tgPhotoUrl: string | null;
  language: Language;
  onboarded: boolean;
  /** ISO date when the bot received the user's video note; null = not verified yet */
  verifiedAt: string | null;
  videoNoteUrl: string | null;
  videoNoteThumbUrl: string | null;
  videoNoteDuration: number | null;

  // Profile
  name: string | null;
  /** Only present on the viewer's own profile */
  email?: string | null;
  /** Own profile only: accepted LEGAL_VERSION, null until the user accepts */
  consentVersion?: string | null;
  title: string;
  bio: string;
  location: string;
  skills: string[];
  experience: number;
  availability: string;
  thumbnailUrl: string | null;
  resumeUrl: string | null;
  resumeText: string | null;

  createdAt: string;
  updatedAt: string;

  /** Viewer's shortlist entry for this user, when viewing someone else */
  shortlist?: { stage: ShortlistStage } | null;
}

/** Compact user shape used in lists (search results, shortlist, applicants) */
export interface UserSummary {
  id: string;
  tgUsername: string | null;
  name: string | null;
  title: string;
  thumbnailUrl: string | null;
  videoNoteThumbUrl: string | null;
  location: string;
  skills: string[];
  shortlist?: { stage: ShortlistStage } | null;
}

export interface TelegramAuthPayload {
  initData: string;
}

export interface AuthResponse {
  token: string;
  user: User;
}
