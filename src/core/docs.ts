import { mkdirSync, writeFileSync, existsSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve, sep } from "node:path";
import { Document, HeadingLevel, Packer, Paragraph, TextRun } from "docx";
import ExcelJS from "exceljs";

export const DEFAULT_OUT_DIR = join(homedir(), "Documents", "Rizzy");

/** A safe file name: letters, numbers, spaces, dashes. Never a path. */
export function safeName(title: string): string {
  const s = title.normalize("NFKD").replace(/[^\w\s.-]/g, "").replace(/\s+/g, " ").trim().slice(0, 60);
  return s && !/^\.+$/.test(s) ? s : "Rizzy note";
}

/** Picks a file name that does not exist yet, and refuses to leave the output folder. */
export function uniquePath(dir: string, title: string, ext: "docx" | "xlsx"): string {
  const base = safeName(title);
  mkdirSync(dir, { recursive: true });
  for (let i = 0; i < 1000; i++) {
    const p = resolve(dir, i === 0 ? `${base}.${ext}` : `${base} (${i}).${ext}`);
    if (!p.startsWith(resolve(dir) + sep)) throw new Error("path escapes the output folder");
    if (!existsSync(p)) return p;
  }
  throw new Error("could not find a free file name");
}

export async function writeDocx(path: string, title: string, body: string): Promise<void> {
  const paragraphs = body.split(/\n{1,}/).map((l) => l.trim()).filter(Boolean);
  const doc = new Document({
    creator: "Rizzy",
    title,
    sections: [{
      children: [
        new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun(title)] }),
        ...paragraphs.map((p) => new Paragraph({ spacing: { after: 160 }, children: [new TextRun(p)] })),
      ],
    }],
  });
  writeFileSync(path, await Packer.toBuffer(doc));
}

export async function writeXlsx(path: string, sheetName: string, rows: string[][]): Promise<void> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Rizzy";
  const ws = wb.addWorksheet(safeName(sheetName).slice(0, 31) || "Sheet1");
  // Numbers stay numbers so formulas work; everything else stays text. Cells starting with = are text, never formulas.
  ws.addRows(rows.map((r) => r.map((c) => (/^-?\d+(\.\d+)?$/.test(c.trim()) ? Number(c) : /^[=+@-]/.test(c) && !/^-?\d/.test(c) ? `'${c}` : c))));
  if (rows.length) ws.getRow(1).font = { bold: true };
  if (rows.length) ws.columns.forEach((c) => { c.width = 24; });
  await wb.xlsx.writeFile(path);
}

/** Splits pasted text into rows: tabs first, then commas, then one column. */
export function textToRows(text: string): string[][] {
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  const sep = lines.some((l) => l.includes("\t")) ? "\t" : lines.some((l) => l.includes(",")) ? "," : null;
  return lines.map((l) => (sep ? l.split(sep).map((c) => c.trim()) : [l.trim()]));
}

/** Turns a web page into readable text. Simple on purpose: drops scripts, menus and tags. */
export function htmlToText(html: string): { title: string; text: string } {
  const title = decode((/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? "").trim());
  let h = html.replace(/<(script|style|noscript|svg|nav|header|footer|aside|form)[\s\S]*?<\/\1>/gi, " ");
  const main = /<(article|main)[^>]*>([\s\S]*?)<\/\1>/i.exec(h);
  if (main) h = main[2];
  h = h.replace(/<\/(p|div|li|h[1-6]|tr|br|section)>|<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, " ");
  const text = decode(h).split("\n").map((l) => l.replace(/\s+/g, " ").trim()).filter((l) => l.length > 0).join("\n");
  return { title, text };
}

function decode(s: string): string {
  return s
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)));
}
