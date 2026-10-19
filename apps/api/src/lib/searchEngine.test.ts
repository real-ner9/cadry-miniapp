import { describe, expect, it } from "vitest";
import { searchUsers, type ScorableUser } from "./searchEngine.js";

const u = (id: string, over: Partial<ScorableUser> = {}): ScorableUser => ({
  id,
  skills: [],
  title: "",
  location: "",
  bio: "",
  experience: 0,
  availability: "immediate",
  ...over,
});

const react = u("react", { skills: ["React", "TypeScript"], title: "Frontend Developer", experience: 6, location: "Berlin" });
const devops = u("devops", { skills: ["Kubernetes", "AWS"], title: "DevOps Engineer", experience: 2, location: "Remote" });
const junior = u("junior", { skills: ["React"], title: "Junior React Developer", experience: 1, bio: "learning typescript" });

describe("searchUsers", () => {
  it("ranks exact skill + title matches first and drops zero-score users", () => {
    const res = searchUsers([devops, junior, react], "frontend typescript");
    expect(res.map((r) => r.user.id)).toEqual(["react", "junior"]);
    expect(res[0].score).toBeGreaterThan(res[1].score);
    expect(res[0].matchReason).toContain("Skills: TypeScript");
    expect(res[0].matchReason).toContain("Title: Frontend Developer");
  });

  it("normalizes scores to 0..100", () => {
    for (const r of searchUsers([react, devops, junior], "react typescript frontend berlin")) {
      expect(r.score).toBeGreaterThanOrEqual(0);
      expect(r.score).toBeLessThanOrEqual(100);
    }
  });

  it("seniority words outrank a title keyword hit on a mismatched candidate", () => {
    const senior = searchUsers([react, junior], "senior react");
    expect(senior[0].user.id).toBe("react");
    const jr = searchUsers([react, junior], "junior react");
    expect(jr[0].user.id).toBe("junior");
  });

  it("applies filters on top of scoring", () => {
    const res = searchUsers([react, junior], "react", { experienceMin: 5 });
    expect(res.map((r) => r.user.id)).toEqual(["react"]);
    expect(searchUsers([react, junior], "react", { location: "berlin" })).toHaveLength(1);
    expect(searchUsers([react, junior], "react", { availability: ["2weeks"] })).toHaveLength(0);
    expect(searchUsers([react, junior], "react", { skills: ["typescript"] }).map((r) => r.user.id)).toEqual(["react"]);
  });

  it("returns everyone as 'Featured Talent' for an empty query", () => {
    const res = searchUsers([react, devops], "   ");
    expect(res).toHaveLength(2);
    expect(res.every((r) => r.matchReason === "Featured Talent" && r.score >= 85)).toBe(true);
  });

  it("keeps the generic type of the input rows", () => {
    const rows = [{ ...react, extra: 1 }];
    const res = searchUsers(rows, "react");
    expect(res[0].user.extra).toBe(1);
  });
});
