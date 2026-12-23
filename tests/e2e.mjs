// Browser check of the shipped page: zero network requests, no raw key left anywhere, no sideways scroll.
// Run: CHROMIUM=/path/to/chrome node tests/e2e.mjs   (needs playwright-core)
import { chromium } from 'playwright-core';
import { fileURLToPath } from 'node:url';
const pages = ['scanner', 'privacy', '404'];
const url = (p) => 'file://' + fileURLToPath(new URL(`../public/${p}.html`, import.meta.url));
const KEY = 'sk-proj-' + 'Zq8wRt2Lm4Np'.repeat(4) + 'E2E9';
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM, args: ['--no-proxy-server'] });
let failed = 0;
const check = (ok, msg) => { console.log((ok ? 'ok   ' : 'FAIL ') + msg); if (!ok) failed++; };
for (const width of [1440, 390]) {
  const page = await browser.newPage({ viewport: { width, height: 900 }, isMobile: width < 600, hasTouch: width < 600 });
  const requests = [], logs = [];
  page.on('request', (r) => { if (!/^(file|data|blob):/.test(r.url())) requests.push(r.url()); });
  page.on('console', (m) => logs.push(m.text()));
  page.on('pageerror', (e) => logs.push('ERROR ' + e.message));
  await page.goto(url('scanner'));
  check(Math.abs(await page.evaluate(() => innerWidth) - (width < 600 ? 920 : width)) <= 2, `${width}px phones get the desktop layout`);
  check(await page.evaluate(() => document.compatMode) === 'CSS1Compat', `${width}px standards mode (has a doctype)`);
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
// Addendum A 0.6 and Addendum B 3: blast-radius line, opt-in leak check, opt-in counter, single connect-src origin.
{
  const fx = (c, n) => c.repeat(Math.ceil(n / c.length)).slice(0, n);
  const keys = [`sk-proj-${fx('Aa1Bb2', 40)}`, `sk-ant-api03-${fx('Cc3Dd4', 40)}`, `gsk_${fx('Ee5Ff6', 44)}`, `AIza${fx('Gg7Hh8', 35)}`];
  const text = `OPENAI_API_KEY=${keys[0]}\nANTHROPIC_API_KEY=${keys[1]}\nGROQ_API_KEY=${keys[2]}\nGEMINI_API_KEY=${keys[3]}\nDATABASE_URL=postgresql://u:${fx('Pw9', 12)}@db/app`;
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const seen = [];
  page.on('request', (r) => { if (!/^(file|data|blob):/.test(r.url())) seen.push({ url: r.url(), method: r.method(), body: r.postData(), headers: r.headers() }); });
  await page.route('https://usekeyshift.dev/**', (route) => {
    return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*' } });
  });
  await page.goto(url('scanner'));
  check((await page.$eval('meta[http-equiv="Content-Security-Policy"]', (m) => /connect-src ([^;]+);/.exec(m.content)[1].trim())) === 'https://usekeyshift.dev', 'CSP allows exactly one connect-src origin');
  await page.fill('#src', text); await page.click('#scanBtn'); await page.waitForTimeout(500);
  check((await page.textContent('#blastLine')).includes('4 AI keys, 1 other secret'), 'blast line says 4 AI keys, 1 other secret');
  check(seen.length === 0, `zero requests after a scan, before any click (${seen.length})`);
  await page.click('#cardBlast'); await page.waitForTimeout(200);
  const card = await page.$eval('#cardImg', (i) => i.src.length);
  check(card > 1000, 'blast-radius share card drawn');
  check(!(await page.$('#leakBtn')), 'no leak check while its list is small');
  const before = seen.length; await page.check('#countScan'); await page.fill('#src', text); await page.click('#scanBtn'); await page.waitForTimeout(400);
  const c = seen.slice(before);
  check(c.length === 1 && c[0].method === 'POST' && c[0].body === '1' && c[0].url.endsWith('/api/metrics/scan'), 'opt-in counter sends the number 1 and nothing else');
  await page.close();
}
await browser.close();
process.exit(failed ? 1 : 0);
