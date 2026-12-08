// Renders the brand pictures from HTML with the e2e Chromium:
//   node scripts/brand-images.mjs        (from apps/web)
// Bot banners go to apps/api/assets/bot (embedded in the API binary), the
// social preview to public/og.png, BotFather uploads to /brand.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, "../../..");
const logo = fs
  .readFileSync(path.join(here, "../public/brand/brand-logo.svg"), "utf8")
  .replace(/fill="(?!none)[^"]*"/g, 'fill="#FF8437"');

const text = {
  ru: {
    tagline: "Найм в Telegram",
    title: "Кружок вместо сопроводительного письма",
    sub: "Вопросы вакансии, ответы видео-кружками, AI-подбор",
    how: "Как это работает",
    steps: [
      ["Вакансия и вопросы", "До трёх вопросов к каждой вакансии"],
      ["Ответы кружками", "Бот спрашивает, кандидат отвечает видео"],
      ["AI читает ответы", "Расшифровка и рейтинг откликов"],
    ],
    names: ["Анна К.", "Илья М.", "Дарья С."],
    rank: "Отклики по совпадению",
    short: "Найм в Telegram: ответы на вопросы вакансии кружками",
  },
  en: {
    tagline: "Hiring in Telegram",
    title: "A video note instead of a cover letter",
    sub: "Vacancy questions, video-note answers, AI matching",
    how: "How it works",
    steps: [
      ["A vacancy with questions", "Up to three questions per vacancy"],
      ["Video-note answers", "The bot asks, the candidate answers on video"],
      ["AI reads the answers", "Transcripts and a ranked list"],
    ],
    names: ["Anna K.", "Ilya M.", "Daria S."],
    rank: "Applicants by match",
    short: "Hiring in Telegram: video-note answers to vacancy questions",
  },
};

const css = `
@import url("https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&family=Kumbh+Sans:wght@500;600;700&display=swap");
* { margin: 0; padding: 0; box-sizing: border-box; }
body { font-family: "Kumbh Sans", sans-serif; color: rgba(255,255,255,.92); background: #0D0D0D; overflow: hidden; }
.canvas { position: relative; width: 100vw; height: 100vh; overflow: hidden;
  background: radial-gradient(60% 70% at 92% -5%, rgba(255,132,55,.34), transparent 62%),
              radial-gradient(45% 55% at -8% 105%, rgba(255,209,129,.12), transparent 60%), #0D0D0D; }
.brand { display: flex; align-items: center; gap: .5em; font-weight: 700; }
.brand svg { height: 1.1em; width: auto; }
.eyebrow { color: #FFD181; font-weight: 700; letter-spacing: .14em; text-transform: uppercase; }
.sub { color: rgba(255,255,255,.62); font-family: Inter, sans-serif; }
.face { display: block; border-radius: 50%; overflow: hidden; flex: none; }
.face svg { display: block; width: 100%; height: 100%; }
.t1 { background: linear-gradient(160deg,#ffc08f,#ff7a3d); fill: rgba(20,10,4,.5); }
.t2 { background: linear-gradient(160deg,#ffe7b3,#e0a542); fill: rgba(20,10,4,.45); }
.t3 { background: linear-gradient(160deg,#5a5a5a,#2c2c2c); fill: rgba(255,255,255,.35); }
.ring { display: block; border-radius: 50%; background: conic-gradient(#FF8437 0 70%, rgba(255,255,255,.14) 70% 100%); }
.card { border: 1px solid rgba(255,255,255,.1); border-radius: 28px; background: #151515; box-shadow: 0 30px 70px rgba(0,0,0,.6); }
.row { display: flex; align-items: center; gap: 16px; padding: 12px 14px; border-radius: 18px; }
.row b { flex: 1; font-weight: 600; }
.row.top { background: rgba(255,132,55,.12); box-shadow: inset 0 0 0 1.5px rgba(255,132,55,.45); }
.row.top i { color: #FF8437; }
.row i { font-style: normal; font-weight: 700; }
.row:not(.top) { opacity: .7; }
`;

const face = (tone, size) =>
  `<span class="face t${tone}" style="width:${size}px;height:${size}px"><svg viewBox="0 0 40 40"><circle cx="20" cy="15" r="7"/><path d="M6 40c0-9 6-15 14-15s14 6 14 15z"/></svg></span>`;

const rank = (t, scale = 1) => `
  <div class="card" style="padding:${20 * scale}px;width:${380 * scale}px;font-size:${20 * scale}px">
    <p class="sub" style="font-size:${13 * scale}px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;padding:0 14px ${10 * scale}px">${t.rank}</p>
    ${[92, 71, 48].map((s, i) => `<div class="row${i ? "" : " top"}">${face(i + 1, 44 * scale)}<b>${t.names[i]}</b><i>${s}%</i></div>`).join("")}
  </div>`;

const page = (body) => `<!doctype html><html><head><meta charset="utf-8"><style>${css}</style></head><body>${body}</body></html>`;

// Hero banner: the bot's welcome picture, the social preview, BotFather's description picture
const hero = (t, { compact = false } = {}) =>
  page(`<div class="canvas" style="display:grid;grid-template-columns:1.15fr .85fr;align-items:center;padding:0 6vw;gap:3vw">
    <div>
      <div class="brand" style="font-size:3.4vw">${logo}Cadry</div>
      <p class="eyebrow" style="font-size:1.5vw;margin-top:5vh">${t.tagline}</p>
      <h1 style="font-size:${compact ? 4.6 : 4.4}vw;line-height:1.05;letter-spacing:-.025em;margin-top:2vh;text-wrap:balance">${t.title}</h1>
      <p class="sub" style="font-size:1.9vw;margin-top:3.5vh;line-height:1.4">${t.sub}</p>
    </div>
    <div style="position:relative;height:74vh">
      <span class="ring" style="position:absolute;top:0;right:4vw;padding:.7vw">${face(1, 0).replace('width:0px;height:0px', "width:21vw;height:21vw")}</span>
      <div style="position:absolute;bottom:0;right:0;transform-origin:bottom right;transform:scale(calc(100vw / 1280px))">${rank(t)}</div>
    </div>
  </div>`);

// One small drawing per step: question bubbles, a video note, a ranked list
const art = [
  `<div style="display:flex;flex-direction:column;gap:1vw">${[78, 62, 70]
    .map((w) => `<span style="width:${w}%;height:2.6vw;border-radius:.5vw 1.3vw 1.3vw 1.3vw;background:#232323"></span>`)
    .join("")}</div>`,
  `<span class="ring" style="display:inline-block;padding:.5vw">${face(1, 0).replace("width:0px;height:0px", "width:11vw;height:11vw")}</span>`,
  `<div style="display:flex;flex-direction:column;gap:1vw">${[
    [92, "#FF8437"],
    [71, "#6b6b6b"],
    [48, "#444"],
  ]
    .map(([w, c]) => `<span style="width:${w}%;height:2.2vw;border-radius:1.1vw;background:${c}"></span>`)
    .join("")}</div>`,
];

const how = (t) =>
  page(`<div class="canvas" style="padding:8vh 6vw;display:flex;flex-direction:column">
    <div style="display:flex;justify-content:space-between;align-items:center">
      <h1 style="font-size:4.4vw;letter-spacing:-.02em">${t.how}</h1>
      <div class="brand" style="font-size:2.6vw">${logo}Cadry</div>
    </div>
    <div style="flex:1;display:grid;grid-template-columns:repeat(3,1fr);gap:2.4vw;margin-top:7vh">
      ${t.steps
        .map(
          ([title, sub], i) => `<div class="card" style="padding:2.6vw;display:flex;flex-direction:column">
        <span style="display:grid;place-items:center;width:5.4vw;height:5.4vw;border:.25vw solid #FF8437;border-radius:50%;color:#FF8437;font-size:2.6vw;font-weight:700">${i + 1}</span>
        <div style="margin-block:auto;padding-block:2vh">${art[i]}</div>
        <h2 style="font-size:2.7vw;line-height:1.15;letter-spacing:-.01em">${title}</h2>
        <p class="sub" style="font-size:1.6vw;line-height:1.4;margin-top:1.6vh">${sub}</p>
      </div>`,
        )
        .join("")}
    </div>
  </div>`);

const avatar = page(`<div class="canvas" style="display:grid;place-items:center;background:radial-gradient(70% 70% at 50% 30%, rgba(255,132,55,.3), transparent 70%), #0D0D0D">
  <div style="width:58vw">${logo.replace("<svg ", '<svg style="width:100%;height:auto" ')}</div></div>`);

const jobs = [
  ...["ru", "en"].flatMap((l) => [
    { html: hero(text[l]), w: 1280, h: 720, out: `apps/api/assets/bot/welcome-${l}.jpg` },
    { html: how(text[l]), w: 1280, h: 720, out: `apps/api/assets/bot/how-${l}.jpg` },
    { html: hero(text[l], { compact: true }), w: 640, h: 360, scale: 2, out: `brand/botfather-description-${l}.png` },
  ]),
  { html: hero(text.ru), w: 1200, h: 630, out: "apps/web/public/og.png" },
  { html: avatar, w: 512, h: 512, out: "brand/bot-avatar.png" },
];

const browser = await chromium.launch();
for (const job of jobs) {
  const page = await browser.newPage({ viewport: { width: job.w, height: job.h }, deviceScaleFactor: job.scale ?? 1 });
  await page.setContent(job.html, { waitUntil: "networkidle" });
  await page.evaluate(() => document.fonts.ready);
  const file = path.join(root, job.out);
  await page.screenshot(job.out.endsWith(".jpg") ? { path: file, type: "jpeg", quality: 88 } : { path: file });
  await page.close();
  console.log(job.out, Math.round(fs.statSync(file).size / 1024) + " KB");
}
await browser.close();
