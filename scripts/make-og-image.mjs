#!/usr/bin/env node
// #594 — renders static/brand/og-card.png (1200×630), the link-preview image
// iMessage / Slack / Discord show for shared Waypoint links. Rendered with
// Playwright's Chromium so it uses the real brand fonts (woff2). Re-run after
// a brand change: `node scripts/make-og-image.mjs`.
import { chromium } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const font = (f) => readFileSync(join(root, 'static/fonts', f)).toString('base64');

const html = `<!doctype html><html><head><style>
@font-face { font-family: Fraunces; src: url(data:font/woff2;base64,${font('fraunces-latin.woff2')}) format('woff2'); font-weight: 100 900; }
@font-face { font-family: Inter; src: url(data:font/woff2;base64,${font('inter-latin.woff2')}) format('woff2'); font-weight: 100 900; }
html,body { margin:0; width:1200px; height:630px; }
body { background:#f6f2ea; color:#1c1b18; display:flex; flex-direction:column; justify-content:center; padding:0 110px; box-sizing:border-box; position:relative; overflow:hidden; }
.mark { position:absolute; right:-70px; top:50%; transform:translateY(-50%); width:520px; height:520px; opacity:.09; }
.row { display:flex; align-items:center; gap:28px; }
.star { width:88px; height:88px; }
h1 { font-family:Fraunces, Georgia, serif; font-weight:500; font-size:120px; letter-spacing:-2.4px; margin:0; line-height:1; }
p { font-family:Inter, system-ui, sans-serif; font-size:38px; color:#4c4a44; margin:36px 0 0 4px; }
.rule { width:96px; height:6px; background:#3e5a3a; border-radius:3px; margin:44px 0 0 4px; }
</style></head><body>
<svg class="mark" viewBox="-50 -50 100 100"><path d="M 0 -50 C 4 -12 12 -4 50 0 C 12 4 4 12 0 50 C -4 12 -12 4 -50 0 C -12 -4 -4 -12 0 -50 Z" fill="#3e5a3a"/></svg>
<div class="row"><svg class="star" viewBox="-50 -50 100 100"><path d="M 0 -50 C 4 -12 12 -4 50 0 C 12 4 4 12 0 50 C -4 12 -12 4 -50 0 C -12 -4 -4 -12 0 -50 Z" fill="#1c1b18"/></svg><h1>Waypoint</h1></div>
<p>Plan the trip together.</p>
<div class="rule"></div>
</body></html>`;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
await page.setContent(html, { waitUntil: 'load' });
await page.evaluate(() => document.fonts.ready);
await page.screenshot({ path: join(root, 'static/brand/og-card.png') });
await browser.close();
console.log('wrote static/brand/og-card.png');
