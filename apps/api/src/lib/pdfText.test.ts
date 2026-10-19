import { describe, expect, it } from "vitest";
import { cleanPdfText } from "./pdfText.js";

describe("cleanPdfText", () => {
  it("drops pdf-parse page separators and collapses blank runs", () => {
    expect(cleanPdfText("Line 1\n\n\n\n-- 1 of 2 --\n\nLine 2\n-- 2 of 2 --")).toBe("Line 1\n\nLine 2");
  });

  it("turns icon-font glyphs into bullets and joins lonely bullets with the next line", () => {
    expect(cleanPdfText("\nBuilt a thing\n\nShipped it")).toBe("• Built a thing\n• Shipped it");
  });

  it("normalizes nbsp, invisible characters and trailing spaces", () => {
    expect(cleanPdfText("A B​  \t \nC   D\u0000")).toBe("A B\nC D");
  });

  it("un-spaces letter-spaced headings but leaves normal text alone", () => {
    expect(cleanPdfText("S U M M A R Y\nI am a dev\nО П Ы Т")).toBe("SUMMARY\nI am a dev\nОПЫТ");
    expect(cleanPdfText("A B testing\nC D")).toBe("A B testing\nC D");
  });

  it("joins words hyphenated across lines with a soft hyphen", () => {
    expect(cleanPdfText("zero-­downtime\nmigra­\ntions")).toBe("zero-­downtime\nmigrations");
  });
});
