import { describe, expect, it } from "vitest";
import { normalizeLanguage, toUser, toUserSummary } from "./mappers.js";

const row = {
  id: "u1",
  telegramId: 123456789012n,
  tgUsername: "ann",
  tgFirstName: "Ann",
  tgLastName: null,
  tgPhotoUrl: null,
  language: "ru",
  onboarded: true,
  verifiedAt: new Date("2026-01-02T03:04:05Z"),
  videoNoteUrl: "/api/media/video-notes/v.mp4",
  videoNoteThumbUrl: "/api/media/video-notes/v.jpg",
  videoNoteDuration: 30,
  name: "Ann Lee",
  email: "ann@example.com",
  title: "Dev",
  bio: "",
  location: "Berlin",
  skills: ["React"],
  experience: 3,
  availability: "immediate",
  thumbnailUrl: null,
  resumeUrl: null,
  resumeText: null,
  createdAt: new Date("2026-01-01T00:00:00Z"),
  updatedAt: new Date("2026-01-01T00:00:00Z"),
};

describe("normalizeLanguage", () => {
  it("maps any ru* code to ru and everything else to en", () => {
    expect(normalizeLanguage("ru")).toBe("ru");
    expect(normalizeLanguage("RU-ru")).toBe("ru");
    expect(normalizeLanguage("en")).toBe("en");
    expect(normalizeLanguage("de")).toBe("en");
    expect(normalizeLanguage(undefined)).toBe("en");
  });
});

describe("toUser", () => {
  it("stringifies telegramId, serializes dates and hides email by default", () => {
    const u = toUser(row);
    expect(u.telegramId).toBe("123456789012");
    expect(u.verifiedAt).toBe("2026-01-02T03:04:05.000Z");
    expect(u.createdAt).toBe("2026-01-01T00:00:00.000Z");
    expect("email" in u).toBe(false);
    expect("shortlist" in u).toBe(false);
  });

  it("includes email for the owner and the viewer's shortlist stage when asked", () => {
    expect(toUser(row, { includePrivate: true }).email).toBe("ann@example.com");
    expect(toUser(row, { shortlistStage: "offer" }).shortlist).toEqual({ stage: "offer" });
    expect(toUser(row, { shortlistStage: null }).shortlist).toBeNull();
  });

  it("falls back to safe defaults for missing profile fields", () => {
    const u = toUser({ ...row, skills: undefined, title: undefined, language: "xx", availability: undefined });
    expect(u.skills).toEqual([]);
    expect(u.title).toBe("");
    expect(u.language).toBe("en");
    expect(u.availability).toBe("immediate");
  });
});

describe("toUserSummary", () => {
  it("only exposes list fields", () => {
    const s = toUserSummary(row, "new");
    expect(Object.keys(s).sort()).toEqual(
      ["id", "location", "name", "shortlist", "skills", "tgUsername", "thumbnailUrl", "title", "videoNoteThumbUrl"].sort(),
    );
    expect(s.shortlist).toEqual({ stage: "new" });
    expect("email" in s).toBe(false);
  });
});
