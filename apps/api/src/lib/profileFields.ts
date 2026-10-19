const AVAILABILITY = new Set(["immediate", "2weeks", "1month", "3months", "not-looking"]);
const MAX_SKILLS = 20;

export interface ProfileUpdate {
  name?: string;
  email?: string | null;
  title?: string;
  location?: string;
  bio?: string;
  experience?: number;
  availability?: string;
  skills?: string[];
  thumbnailUrl?: string | null;
}

/**
 * Whitelists and normalizes editable profile fields from a request body.
 * Shared by PUT /api/me/profile and POST /api/onboarding/complete.
 */
export function pickProfileFields(body: Record<string, unknown>): ProfileUpdate {
  const out: ProfileUpdate = {};

  if (typeof body.name === "string") out.name = body.name.trim().slice(0, 80);
  if (body.email === null) out.email = null;
  else if (typeof body.email === "string") out.email = body.email.trim().slice(0, 120) || null;
  if (typeof body.title === "string") out.title = body.title.trim().slice(0, 80);
  if (typeof body.location === "string") out.location = body.location.trim().slice(0, 80);
  if (typeof body.bio === "string") out.bio = body.bio.trim().slice(0, 1000);
  if (typeof body.experience === "number" && Number.isFinite(body.experience)) {
    out.experience = Math.max(0, Math.min(50, Math.round(body.experience)));
  }
  if (typeof body.availability === "string" && AVAILABILITY.has(body.availability)) {
    out.availability = body.availability;
  }
  if (Array.isArray(body.skills)) {
    const seen = new Set<string>();
    out.skills = [];
    for (const s of body.skills) {
      if (typeof s !== "string") continue;
      const v = s.trim().slice(0, 40);
      const key = v.toLowerCase();
      if (!v || seen.has(key)) continue;
      seen.add(key);
      out.skills.push(v);
      if (out.skills.length >= MAX_SKILLS) break;
    }
  }
  if (body.thumbnailUrl === null) out.thumbnailUrl = null;
  else if (typeof body.thumbnailUrl === "string") out.thumbnailUrl = body.thumbnailUrl;

  return out;
}
