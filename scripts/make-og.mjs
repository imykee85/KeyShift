// Renders public/og.png (1200x630 link preview) from the page's own share card, using the sample scan.
import { chromium } from 'playwright-core';
import { fileURLToPath } from 'node:url';
import { writeFileSync } from 'node:fs';
const b = await chromium.launch({ executablePath: process.env.CHROMIUM, args: ['--no-proxy-server'] });
const p = await b.newPage();
await p.goto('file://' + fileURLToPath(new URL('../public/scanner.html', import.meta.url)));
await p.waitForTimeout(600);
const data = await p.evaluate(() => document.getElementById('cardImg').src);
writeFileSync(new URL('../public/og.png', import.meta.url), Buffer.from(data.split(',')[1], 'base64'));
await b.close();
