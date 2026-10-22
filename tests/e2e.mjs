// Browser check of the shipped page: zero network requests, no raw key left anywhere, no sideways scroll.
// Run: CHROMIUM=/path/to/chrome node tests/e2e.mjs   (needs playwright-core)
import { chromium } from 'playwright-core';
import { fileURLToPath } from 'node:url';
const pages = ['index', 'privacy', 'join', 'thanks', 'join-error', '404'];
const url = (p) => 'file://' + fileURLToPath(new URL(`../public/${p}.html`, import.meta.url));
const KEY = 'sk-proj-' + 'Zq8wRt2Lm4Np'.repeat(4) + 'E2E9';
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM, args: ['--no-proxy-server'] });
let failed = 0;
const check = (ok, msg) => { console.log((ok ? 'ok   ' : 'FAIL ') + msg); if (!ok) failed++; };
for (const width of [1440, 390]) {
  const page = await browser.newPage({ viewport: { width, height: 900 } });
  const requests = [], logs = [];
  page.on('request', (r) => { if (!/^(file|data|blob):/.test(r.url())) requests.push(r.url()); });
  page.on('console', (m) => logs.push(m.text()));
  page.on('pageerror', (e) => logs.push('ERROR ' + e.message));
  await page.goto(url('index'));
  await page.fill('#src', `NEXT_PUBLIC_OPENAI_API_KEY=${KEY}`);
  await page.click('#scanBtn');
  await page.waitForTimeout(400);
  check((await page.textContent('#level')) === 'Elevated', `${width}px public key scores Elevated`);
  const leak = await page.evaluate((k) => {
    const dom = [...document.body.children].filter((e) => e.tagName !== 'SCRIPT').some((e) => e.outerHTML.includes(k));
    return dom || document.getElementById('src').value.includes(k) || JSON.stringify(localStorage).includes(k)
      || JSON.stringify(sessionStorage).includes(k) || document.getElementById('cardImg').alt.includes(k);
  }, KEY);
  check(!leak, `${width}px raw key not in DOM, textarea or storage`);
  check(!logs.some((l) => l.includes(KEY)) && !logs.some((l) => l.startsWith('ERROR')), `${width}px no key in console, no errors`);
  check(requests.length === 0, `${width}px zero network requests (${requests.length})`);
  for (const p of pages) {
    await page.goto(url(p));
    check(!(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)), `${width}px ${p}: no sideways scroll`);
  }
  await page.close();
}
await browser.close();
process.exit(failed ? 1 : 0);
