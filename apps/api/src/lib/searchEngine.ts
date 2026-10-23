import type { SearchFilters } from "@cadry/types";

/** Minimal shape the scorer needs — a full User or a Prisma select both work */
export interface ScorableUser {
  id: string;
  skills: string[];
  title: string;
  location: string;
  bio: string;
  experience: number;
  availability: string;
}

export interface ScoredUser<T extends ScorableUser = ScorableUser> {
  user: T;
  score: number;
  matchReason: string;
}

const SENIORITY_WEIGHT = 20;

function seniorityAdjustment(queryLower: string, experience: number): number {
  let adj = 0;
  if (queryLower.includes("senior")) adj += experience >= 5 ? SENIORITY_WEIGHT : experience <= 2 ? -SENIORITY_WEIGHT : 0;
  if (queryLower.includes("lead")) adj += experience >= 8 ? SENIORITY_WEIGHT : experience < 4 ? -SENIORITY_WEIGHT : 0;
  if (queryLower.includes("junior")) adj += experience <= 3 ? SENIORITY_WEIGHT : experience >= 6 ? -SENIORITY_WEIGHT : 0;
  return adj;
}

export function searchUsers<T extends ScorableUser>(
  users: T[],
  query: string,
  filters?: SearchFilters,
): ScoredUser<T>[] {
  // Empty query: everyone who passes the filters, "featured" order
  if (!query.trim()) {
    return users
      .filter((user) => applyFilters(user, filters))
      .map((user) => ({
        user,
        score: Math.floor(Math.random() * 16) + 85, // 85-100
        matchReason: "Featured Talent",
      }))
      .sort((a, b) => b.score - a.score);
  }

  const tokens = query.toLowerCase().trim().split(/\s+/);
  const queryLower = query.toLowerCase();

  return users
    .map((user): ScoredUser<T> => {
      let totalScore = 0;
      const matchReasons: string[] = [];
      const matchedSkills: string[] = [];

      for (const skill of user.skills) {
        const skillLower = skill.toLowerCase();
        if (tokens.some((token) => token === skillLower)) {
          totalScore += 25;
          matchedSkills.push(skill);
        } else if (tokens.some((token) => skillLower.includes(token))) {
          totalScore += 15;
          matchedSkills.push(skill);
        }
      }
      if (matchedSkills.length > 0) matchReasons.push(`Skills: ${matchedSkills.join(", ")}`);

      const titleLower = user.title.toLowerCase();
      const titleMatches = tokens.filter((token) => titleLower.includes(token));
      if (titleMatches.length > 0) {
        totalScore += titleMatches.length * 20;
        matchReasons.push(`Title: ${user.title}`);
      }

      const locationLower = user.location.toLowerCase();
      const locationMatches = tokens.filter((token) => locationLower.includes(token));
      if (locationMatches.length > 0) {
        totalScore += locationMatches.length * 15;
        matchReasons.push(`Location: ${user.location}`);
      }

      const bioLower = user.bio.toLowerCase();
      const bioMatches = tokens.filter((token) => bioLower.includes(token));
      if (bioMatches.length > 0) totalScore += bioMatches.length * 5;

      // Seniority words in the query are a strong signal: reward a matching
      // experience band and push clearly mismatched candidates down, so
      // "senior react" doesn't rank a 1-year "Junior React Developer" first
      // just because the word "react" sits in their title.
      totalScore += seniorityAdjustment(queryLower, user.experience);

      // Normalize to 0-100 against the best possible score for this query
      const maxPossibleScore = tokens.length * (25 + 20 + 15 + 5) + SENIORITY_WEIGHT;
      const normalizedScore =
        maxPossibleScore > 0 ? Math.min(100, Math.round((totalScore / maxPossibleScore) * 100)) : 0;

      return {
        user,
        score: normalizedScore,
        matchReason: matchReasons.length > 0 ? matchReasons.join(" | ") : "General match",
      };
    })
    .filter((scored) => scored.score > 0)
    .filter((scored) => applyFilters(scored.user, filters))
    .sort((a, b) => b.score - a.score);
}

export function applyFilters(user: ScorableUser, filters?: SearchFilters): boolean {
  if (!filters) return true;

  if (filters.skills && filters.skills.length > 0) {
    const userSkillsLower = user.skills.map((s) => s.toLowerCase());
    const hasAllSkills = filters.skills.every((skill) =>
      userSkillsLower.some((us) => us.includes(skill.toLowerCase())),
    );
    if (!hasAllSkills) return false;
  }

  if (filters.location && !user.location.toLowerCase().includes(filters.location.toLowerCase())) {
    return false;
  }

  if (filters.experienceMin !== undefined && user.experience < filters.experienceMin) return false;
  if (filters.experienceMax !== undefined && user.experience > filters.experienceMax) return false;

  if (filters.availability && filters.availability.length > 0 && !filters.availability.includes(user.availability)) {
    return false;
  }

  return true;
}
