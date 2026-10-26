import { describe, expect, it } from "vitest";
import { pickProfileFields } from "./profileFields.js";

describe("pickProfileFields", () => {
  it("trims, caps and whitelists", () => {
    const out = pickProfileFields({
      name: "  Ann  ",
      title: "x".repeat(200),
      bio: " hi ",
      experience: 7.6,
      availability: "2weeks",
      email: "  ann@example.com ",
      thumbnailUrl: "/api/media/images/x.jpg",
      onboarded: true, // not editable
      telegramId: "1", // not editable
    });
    expect(out).toEqual({
      name: "Ann",
      title: "x".repeat(80),
      bio: "hi",
      experience: 8,
      availability: "2weeks",
      email: "ann@example.com",
      thumbnailUrl: "/api/media/images/x.jpg",
    });
    expect("onboarded" in out).toBe(false);
  });

  it("ignores unknown availability and clamps experience", () => {
    expect(pickProfileFields({ availability: "whenever" }).availability).toBeUndefined();
    expect(pickProfileFields({ experience: -3 }).experience).toBe(0);
    expect(pickProfileFields({ experience: 120 }).experience).toBe(50);
    expect(pickProfileFields({ experience: "3" }).experience).toBeUndefined();
  });

  it("dedupes skills case-insensitively, keeps order, caps at 20", () => {
    const skills = ["React", " react", "TypeScript", "", 5, "typescript ", ...Array.from({ length: 30 }, (_, i) => `s${i}`)];
    const out = pickProfileFields({ skills }).skills!;
    expect(out.slice(0, 2)).toEqual(["React", "TypeScript"]);
    expect(out).toHaveLength(20);
    expect(new Set(out.map((s) => s.toLowerCase())).size).toBe(20);
  });

  it("allows clearing nullable fields", () => {
    expect(pickProfileFields({ email: null, thumbnailUrl: null })).toEqual({ email: null, thumbnailUrl: null });
    expect(pickProfileFields({ email: "   " }).email).toBeNull();
  });
});
