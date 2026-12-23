// Takes the README pictures from the browser demo (`npm run dev` must be running).
// Uses a globally installed Playwright: NODE_PATH=$(npm root -g) node scripts/screenshots.cjs
const { chromium } = require("playwright");
const out = "docs/screenshots";
(async () => {
  const b = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
  const open = async (q = "") => {
    const p = await b.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 });
    await p.goto("http://127.0.0.1:5173/" + q);
    await p.waitForFunction(() => window.__rizzyReady === true, null, { timeout: 30000 });
    await p.waitForTimeout(1200);
    return p;
  };
  const say = async (p, t) => { await p.mouse.move(330, 380); await p.fill("input", t); await p.keyboard.press("Enter"); await p.waitForTimeout(900); };

  let p = await open();
  await p.mouse.move(330, 380); await p.waitForTimeout(800);
  await p.screenshot({ path: `${out}/01-home.png` });
  await say(p, "open wps");
  await say(p, "remind me to stretch in 10 minutes");
  await say(p, "what are my reminders");
  await p.screenshot({ path: `${out}/02-open-and-remind.png` });
  await say(p, "type hello team into the notes");
  await p.waitForSelector("[data-testid=approval]");
  await p.screenshot({ path: `${out}/03-asks-before-typing.png` });
  await p.click("text=Approve"); await p.waitForTimeout(900);
  await say(p, "close notes");
  await p.screenshot({ path: `${out}/04-asks-before-closing.png` });
  await p.close();

  p = await open();
  await say(p, "write a document called Meeting notes");
  await say(p, "make a spreadsheet called Budget");
  await say(p, "take a screenshot");
  await p.screenshot({ path: `${out}/05-documents-and-screenshot.png` });
  await p.close();

  for (const m of ["listening", "thinking", "speaking", "happy", "error"]) {
    p = await open(`?mood=${m}`);
    await p.setViewportSize({ width: 700, height: 800 });
    await p.waitForTimeout(500);
    await p.screenshot({ path: `${out}/mood-${m}.png`, clip: { x: 0, y: 0, width: 700, height: 800 } });
    await p.close();
  }
  await b.close();
})();
