// 開発用: 実際のアプリをブラウザで動かして遊ぶための部品
import { createRequire } from 'node:module';
import { createServer } from 'vite';
const { chromium } = createRequire(import.meta.url)('playwright');

export async function open({ w = 390, h = 844, dpr = 1, touch = true, save = null, quality = null, url = null, freeze = true } = {}) {
  let server = null;
  let base = url;
  if (!base) {
    server = await createServer({ configFile: false, root: new URL('..', import.meta.url).pathname, base: './', server: { port: 0, host: '127.0.0.1', hmr: false }, logLevel: 'error', optimizeDeps: { include: ['three'] } });
    await server.listen();
    base = server.resolvedUrls.local[0] + 'game.html';
  }
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: dpr, hasTouch: touch, isMobile: touch, locale: 'ja-JP', timezoneId: 'Asia/Tokyo' });
  const page = await ctx.newPage();
  const logs = [];
  page.on('console', (m) => { if ((m.type() === 'error' || m.type() === 'warning') && !/GPU stall|swiftshader|software|KHR_parallel/i.test(m.text())) logs.push(`[${m.type()}] ${m.text().slice(0, 900)}`); });
  page.on('pageerror', (e) => logs.push(`[pageerror] ${String(e.stack).slice(0, 1200)}`));
  if (save) await ctx.addInitScript((d) => { if (!sessionStorage.getItem('set')) { localStorage.setItem('nuipug-golf', JSON.stringify(d)); sessionStorage.setItem('set', '1'); } }, save);
  await page.goto(base);
  await page.waitForFunction(() => window.app, null, { timeout: 20000 });
  await page.evaluate(({ quality, freeze }) => {
    const app = window.app;
    app.stage.auto = false;
    if (quality) app.stage.setQuality(quality);
    const r = app.stage.renderer;
    const real = r.render.bind(r);
    window.draw = true;
    // 描画を止めると、ソフトウェア描画でも時間どおりに進む
    r.render = (...a) => { if (window.draw) real(...a); };
    window.draw = !freeze;
    window.drawOnce = () => { window.draw = true; app.stage.frame(0.0001); window.draw = false; };
    window.sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
    window.until = async (f, ms = 15000) => { const t = performance.now(); while (!f()) { if (performance.now() - t > ms) throw new Error('timeout: ' + f); await new Promise((ok) => requestAnimationFrame(ok)); } };
    window.press = (el, x = 5, y = 5) => { const r = el.getBoundingClientRect?.() ?? { left: 0, top: 0, width: 10, height: 10 }; el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, pointerId: 1, pointerType: 'touch', isPrimary: true, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 })); void x; void y; };
    // しっぽゲージを実際に3回押す
    window.swingAt = async (power, off = 0) => {
      const p = app.play;
      await until(() => p.phase === 'aim');
      press(app.hud.gauge.canvas);
      await until(() => p.swing && (p.swing.pos >= power - 0.02 || p.swing.phase === 'fall'));
      const LAG = 0.026;
      await until(() => { const sw = p.swing; const t = performance.now() / 1000 - LAG; return sw.phase === 'fall' || (t - sw.t0) * sw.tune.up >= power; });
      press(document.body);
      await until(() => p.hit || performance.now() / 1000 - LAG >= p.swing.hitTime + off - 0.004);
      if (!p.hit) press(document.body);
    };
    window.text = () => document.querySelector('#app').innerText.replace(/\n+/g, ' | ');
    window.clickText = (t) => { const b = [...document.querySelectorAll('button')].filter((e) => e.textContent.includes(t) && e.offsetParent && !e.closest('.leaving')); if (!b.length) throw new Error('no button: ' + t); b.at(-1).click(); };
  }, { quality, freeze });
  const shot = async (path) => {
    await page.evaluate(() => window.drawOnce());
    await page.screenshot({ path });
  };
  return { page, ctx, browser, logs, shot, close: async () => { await browser.close(); await server?.close(); } };
}
