import type { Language, ShortlistStage, User, UserSummary } from "@cadry/types";

export function normalizeLanguage(code?: string | null): Language {
  return code?.toLowerCase().startsWith("ru") ? "ru" : "en";
}

interface ToUserOptions {
  /** Include fields only the owner should see (email) */
  includePrivate?: boolean;
  /** Viewer's shortlist stage for this user, when known */
  shortlistStage?: ShortlistStage | null;
}

/**
 * Converts a database user record to the public User type.
 * SECURITY: telegramId is exposed as a string; email only with includePrivate.
 */
export function toUser(row: any, opts: ToUserOptions = {}): User {
  const user: User = {
    id: row.id,
    telegramId: String(row.telegramId),
    tgUsername: row.tgUsername ?? null,
    tgFirstName: row.tgFirstName,
    tgLastName: row.tgLastName ?? null,
    tgPhotoUrl: row.tgPhotoUrl ?? null,
    language: row.language === "ru" ? "ru" : "en",
    onboarded: row.onboarded,
    verifiedAt: row.verifiedAt ? row.verifiedAt.toISOString() : null,
    videoNoteUrl: row.videoNoteUrl ?? null,
    videoNoteThumbUrl: row.videoNoteThumbUrl ?? null,
    videoNoteDuration: row.videoNoteDuration ?? null,
    name: row.name ?? null,
    title: row.title ?? "",
    bio: row.bio ?? "",
    location: row.location ?? "",
    skills: row.skills ?? [],
    experience: row.experience ?? 0,
    availability: row.availability ?? "immediate",
    thumbnailUrl: row.thumbnailUrl ?? null,
    resumeUrl: row.resumeUrl ?? null,
    resumeText: row.resumeText ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
  if (opts.includePrivate) {
    user.email = row.email ?? null;
    user.consentVersion = row.consentVersion ?? null;
  }
  if (opts.shortlistStage !== undefined) {
    user.shortlist = opts.shortlistStage ? { stage: opts.shortlistStage } : null;
  }
  return user;
}

/** Prisma `select` for list rows mapped by toUserSummary */
export const userSummarySelect = {
  id: true,
  tgUsername: true,
  name: true,
  title: true,
  thumbnailUrl: true,
  videoNoteThumbUrl: true,
  location: true,
  skills: true,
} as const;

export function toUserSummary(row: any, shortlistStage?: ShortlistStage | null): UserSummary {
  const summary: UserSummary = {
    id: row.id,
    tgUsername: row.tgUsername ?? null,
    name: row.name ?? null,
    title: row.title ?? "",
    thumbnailUrl: row.thumbnailUrl ?? null,
    videoNoteThumbUrl: row.videoNoteThumbUrl ?? null,
    location: row.location ?? "",
    skills: row.skills ?? [],
  };
  if (shortlistStage !== undefined) {
    summary.shortlist = shortlistStage ? { stage: shortlistStage } : null;
  }
  return summary;
}
