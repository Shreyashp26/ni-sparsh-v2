import { existsSync } from "node:fs";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { htmlToText, safeName, textToRows, uniquePath, writeDocx, writeXlsx } from "@/core/docs";

const tmp = () => mkdtempSync(join(tmpdir(), "rizzy-test-"));

describe("file names", () => {
  it("never produces a path", () => {
    expect(safeName("../../etc/passwd")).not.toMatch(/[\\/]/);
    expect(safeName("..")).toBe("Rizzy note");
    expect(safeName("Trip: Paris & Rome!")).toBe("Trip Paris Rome");
  });
  it("finds a free name", () => {
    const d = tmp();
    const a = uniquePath(d, "Notes", "docx");
    writeFileSync(a, "x");
    expect(uniquePath(d, "Notes", "docx")).toMatch(/Notes \(1\)\.docx$/);
  });
});

describe("documents", () => {
  it("writes a docx that is a real zip with the text inside", async () => {
    const p = join(tmp(), "a.docx");
    await writeDocx(p, "My title", "First line\nSecond line");
    const buf = readFileSync(p);
    expect(buf.subarray(0, 2).toString()).toBe("PK");
    const JSZip = (await import("jszip")).default;
    const xml = await (await JSZip.loadAsync(buf)).file("word/document.xml")!.async("string");
    expect(xml).toContain("My title");
    expect(xml).toContain("Second line");
  });
  it("writes an empty spreadsheet when no content is given", async () => {
    const p = join(tmp(), "empty.xlsx");
    await writeXlsx(p, "Budget", []);
    expect(existsSync(p)).toBe(true);
  });
  it("writes an xlsx that reads back, with numbers kept as numbers and formulas neutralised", async () => {
    const p = join(tmp(), "a.xlsx");
    await writeXlsx(p, "Budget", [["Item", "Cost"], ["Tea", "3.5"], ["=HYPERLINK(\"http://x\")", "2"]]);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.readFile(p);
    const ws = wb.getWorksheet("Budget")!;
    expect(ws.getCell("B2").value).toBe(3.5);
    expect(String(ws.getCell("A3").value).startsWith("'=")).toBe(true);
  });
  it("splits pasted text into rows", () => {
    expect(textToRows("a\tb\nc\td")).toEqual([["a", "b"], ["c", "d"]]);
    expect(textToRows("a, b\nc, d")).toEqual([["a", "b"], ["c", "d"]]);
    expect(textToRows("one\n\ntwo")).toEqual([["one"], ["two"]]);
  });
  it("turns a web page into text without scripts and menus", () => {
    const html = `<html><head><title>My &amp; Page</title><script>evil()</script></head><body><nav>Menu</nav><article><h1>Hello</h1><p>First&nbsp;para.</p><p>Second para.</p></article><footer>Bye</footer></body></html>`;
    const { title, text } = htmlToText(html);
    expect(title).toBe("My & Page");
    expect(text).toBe("Hello\nFirst para.\nSecond para.");
  });
});
