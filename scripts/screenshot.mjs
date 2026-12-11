// Render every demo page with Playwright Chromium into docs/screenshots/<name>.jpg (JPEG q85 keeps the repo small).
// Usage: node scripts/screenshot.mjs [name ...]   (default: all pages)
import { createRequire } from 'node:module';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { listen, ROOT } from './serve.mjs';

async function loadPlaywright() {
  try {
    return await import('playwright');
  } catch {
    // Not in local node_modules: fall back to a global install.
    const require = createRequire(import.meta.url);
    try {
      return require('playwright');
    } catch {
      const { execSync } = await import('node:child_process');
      const globalRoot = execSync('npm root -g').toString().trim();
      return createRequire(join(globalRoot, 'noop.js'))('playwright');
    }
  }
}

const PAGES = [
  { name: 'showcase', path: 'demo/showcase.html', viewport: { width: 1440, height: 900 } },
  { name: 'index', path: 'demo/index.html', viewport: { width: 1440, height: 900 } },
  { name: 'phone', path: 'demo/phone.html', viewport: { width: 1000, height: 1000 } },
  { name: 'music', path: 'demo/music.html', viewport: { width: 1440, height: 900 } },
  { name: 'dark', path: 'demo/dark.html', viewport: { width: 1440, height: 900 } },
];

const only = process.argv.slice(2);
const pages = only.length ? PAGES.filter((p) => only.includes(p.name)) : PAGES;

const outDir = join(ROOT, 'docs', 'screenshots');
await mkdir(outDir, { recursive: true });

const { chromium } = await loadPlaywright();
const { server, url } = await listen(0);
let browser;
let failed = false;
try {
  browser = await chromium.launch();
  for (const page of pages) {
    const context = await browser.newContext({ viewport: page.viewport, deviceScaleFactor: 2 });
    const tab = await context.newPage();
    const errors = [];
    tab.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    tab.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(`console.${m.type()}: ${m.text()}`); });
    tab.on('requestfailed', (r) => errors.push(`requestfailed: ${r.url()}`));
    tab.on('response', (r) => { if (r.status() >= 400) errors.push(`HTTP ${r.status()}: ${r.url()}`); });

    await tab.goto(url + page.path, { waitUntil: 'networkidle' });
    await tab.evaluate(() => document.fonts && document.fonts.ready);
    await tab.waitForTimeout(500); // let ResizeObserver + filter maps settle
    const glassCount = await tab.evaluate(() => (Array.isArray(window.lg) ? window.lg.length : window.lg ? 'set' : 0));
    const file = join(outDir, `${page.name}.jpg`);
    await tab.screenshot({ path: file, fullPage: true, type: "jpeg", quality: 85 });
    console.log(`✓ ${page.name.padEnd(6)} → ${file}  (glass controllers: ${glassCount})`);
    for (const e of errors) { console.log(`    ${e}`); }
    await context.close();
  }
} catch (err) {
  failed = true;
  console.error(err);
} finally {
  if (browser) await browser.close();
  server.close();
}
process.exit(failed ? 1 : 0);
