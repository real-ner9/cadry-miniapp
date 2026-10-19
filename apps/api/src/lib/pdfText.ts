import { PDFParse } from "pdf-parse";

/**
 * Extracts plain text from a PDF resume for search/embeddings.
 * Returns "" for scanned PDFs without a text layer.
 */
export async function extractPdfText(buffer: Buffer, maxChars = 20_000): Promise<string> {
  const parser = new PDFParse({ data: buffer });
  try {
    const result = await parser.getText();
    return result.text
      .replace(/^-- \d+ of \d+ --$/gm, "") // pdf-parse page separators
      .replace(/ /g, "")
      .replace(/[ \t]+\n/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim()
      .slice(0, maxChars);
  } finally {
    await parser.destroy();
  }
}
