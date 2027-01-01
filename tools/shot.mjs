// 開発用: node tools/shot.mjs 出力.png "mode=pug&yaw=20" [幅] [高さ] ... を何組でも並列で撮る
import { createRequire } from 'node:module';
import { createServer } from 'vite';
const { chromium } = createRequire(import.meta.url)('playwright');
const args = process.argv.slice(2);
const jobs = [];
for (let i = 0; i < args.length; i += 2) jobs.push({ out: args[i], q: args[i + 1] });
const size = (process.env.SIZE ?? '900x700').split('x').map(Number);
const server = await createServer({ configFile: false, root: process.cwd(), server: { port: 0, host: '127.0.0.1' }, logLevel: 'error', optimizeDeps: { include: ['three'] } });
await server.listen();
const base = server.resolvedUrls.local[0];
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
await Promise.all(jobs.map(async (j) => {
  const page = await browser.newPage({ viewport: { width: size[0], height: size[1] } });
  const logs = [];
  page.on('console', (m) => { if ((m.type() === 'error' || m.type() === 'warning') && !m.text().includes('GPU stall')) logs.push(m.text().slice(0, 1500)); });
  page.on('pageerror', (e) => logs.push(String(e.stack).slice(0, 1500)));
  await page.goto(`${base}tools/view.html?${j.q}`);
  await page.waitForFunction(() => document.title === 'done', null, { timeout: 90000 }).catch((e) => logs.push(String(e)));
  await page.screenshot({ path: j.out });
  console.log(j.out, await page.evaluate(() => window.__done), logs.slice(0, 4).join('\n'));
  await page.close();
}));
if (process.env.SHEET) {
  // 何枚かをまとめて1枚の見本帳にする
  const cols = Number(process.env.COLS ?? 4);
  const page = await browser.newPage({ viewport: { width: size[0] * cols, height: size[1] * Math.ceil(jobs.length / cols) } });
  const { readFileSync } = await import('node:fs');
  await page.setContent(`<body style="margin:0;display:grid;grid-template-columns:repeat(${cols},1fr)">${jobs.map((j) => `<div style="position:relative"><img src="data:image/png;base64,${readFileSync(j.out).toString('base64')}" style="display:block;width:100%"><b style="position:absolute;left:4px;top:2px;font:14px sans-serif">${j.q.replace(/&/g, ' ').slice(0, 70)}</b></div>`).join('')}`);
  await page.screenshot({ path: process.env.SHEET });
}
await browser.close();
await server.close();
