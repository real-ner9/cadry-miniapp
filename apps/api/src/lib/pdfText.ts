import { PDFParse } from "pdf-parse";

/**
 * Extracts plain text from a PDF resume for display, search and embeddings.
 * Returns "" for scanned PDFs without a text layer.
 */
export async function extractPdfText(buffer: Buffer, maxChars = 20_000): Promise<string> {
  const parser = new PDFParse({ data: buffer });
  try {
    const result = await parser.getText();
    return cleanPdfText(result.text).slice(0, maxChars);
  } finally {
    await parser.destroy();
  }
}

const PAGE_SEPARATOR = /^-- \d+ of \d+ --$/gm;
// Icon fonts (FontAwesome & co.) land in the Private Use Area — usually bullets
const PRIVATE_USE = /[-]/g;
const INVISIBLE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F​-‏﻿]/g;
const NBSP = / /g;
const SOFT_HYPHEN_BREAK = /­\n/g;
// "S U M M A R Y" — letter-spaced section headings (single line only)
const SPACED_CAPS_LINE = /^(?:[A-ZА-ЯЁ][ \t]){2,}[A-ZА-ЯЁ][ \t]*$/gm;
// a bullet glyph alone on a line belongs to the next line
const LONELY_BULLET = /^[ \t]*•[ \t]*\n[ \t]*/gm;

/**
 * Resume PDFs come out of pdf.js with icon-font glyphs, non-breaking spaces,
 * page separators and ragged line breaks. Normalize to something readable.
 */
export function cleanPdfText(raw: string): string {
  return raw
    .replace(PAGE_SEPARATOR, "")
    .replace(PRIVATE_USE, "•")
    .replace(INVISIBLE, "")
    .replace(NBSP, " ")
    .replace(/\r\n?/g, "\n")
    .replace(SOFT_HYPHEN_BREAK, "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/[ \t]{2,}/g, " ")
    .replace(SPACED_CAPS_LINE, (m) => m.replace(/[ \t]+/g, ""))
    .replace(LONELY_BULLET, "• ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
