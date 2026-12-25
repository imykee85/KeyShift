// Renders public/og.png (1200x630 link preview) from the homepage hero itself. Run after changing the hero.
import { chromium } from 'playwright-core';
import { fileURLToPath } from 'node:url';
const b = await chromium.launch({ executablePath: process.env.CHROMIUM, args: ['--no-proxy-server', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: 1200, height: 630 }, reducedMotion: 'reduce', colorScheme: 'light' });
await p.addInitScript(() => addEventListener('DOMContentLoaded', () => {
  const s = document.createElement('style'); // the preview is small: no menu, and the hero exactly fills the picture
  s.textContent = '.mcpbar{display:none} .hero{min-height:630px!important;height:630px} nav>:not(.brand){display:none!important} .foot .ctas{display:none} .foot{padding-bottom:30px} h1{font-size:84px!important;margin-top:6px!important} .foot .lead{font-size:22px;max-width:40em}';
  document.head.appendChild(s);
}));
await p.goto('file://' + fileURLToPath(new URL('../public/scanner.html', import.meta.url)));
await p.waitForTimeout(2500);
await p.screenshot({ path: fileURLToPath(new URL('../public/og.png', import.meta.url)) });
await b.close();
