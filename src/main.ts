import './ui/fonts.css';
import './ui/style.css';
import { App } from './app';

interface Hot {
  data?: unknown;
  ready?: (start: (carried: unknown) => void) => void;
  snapshot?: (f: () => unknown) => void;
}

/** ボタンや札に使う布の模様。細かい繊維と織り目を1枚だけ描いて、くり返し敷く */
function weave(): void {
  const c = document.createElement('canvas');
  c.width = c.height = 120;
  const g = c.getContext('2d');
  if (!g) return;
  let seed = 7;
  const rnd = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 900; i++) {
    const a = rnd() * Math.PI;
    const l = 3 + rnd() * 7;
    const x = rnd() * 120;
    const y = rnd() * 120;
    g.strokeStyle = rnd() < 0.5 ? `rgba(255,255,255,${0.05 + rnd() * 0.11})` : `rgba(70,40,20,${0.03 + rnd() * 0.06})`;
    g.lineWidth = 0.7 + rnd() * 0.7;
    for (const ox of [-120, 0, 120])
      for (const oy of [-120, 0, 120]) {
        g.beginPath();
        g.moveTo(x + ox, y + oy);
        g.quadraticCurveTo(x + ox + Math.cos(a) * l * 0.5 + rnd(), y + oy + Math.sin(a) * l * 0.5, x + ox + Math.cos(a) * l, y + oy + Math.sin(a) * l);
        g.stroke();
      }
  }
  document.documentElement.style.setProperty('--weave', `url(${c.toDataURL()})`);
}

async function boot(carried: unknown): Promise<void> {
  const root = document.getElementById('app')!;
  const cover = document.getElementById('loading');
  weave();
  try {
    await Promise.race([
      Promise.all(['400 20px "Mochiy Pop One"', '500 16px "Zen Maru Gothic"', '700 16px "Zen Maru Gothic"', '900 16px "Zen Maru Gothic"'].map((f) => document.fonts.load(f, 'ぬいパグ'))),
      new Promise((r) => window.setTimeout(r, 2500)),
    ]);
  } catch {
    // 読めなければ、端末の丸ゴシックで表示する
  }
  let app: App;
  try {
    app = new App(root, carried);
  } catch (e) {
    console.error(e);
    if (cover) cover.textContent = 'このブラウザでは3Dを表示できませんでした。べつのブラウザでためしてね。';
    return;
  }
  (window as unknown as { claude?: { hot?: Hot } }).claude?.hot?.snapshot?.(() => app.hot());
  if (import.meta.env.DEV) (window as unknown as { app: App }).app = app;
  app.start();
  const main = app.main();
  window.setTimeout(() => {
    cover?.classList.add('off');
    window.setTimeout(() => cover?.remove(), 400);
  }, 420);
  await main;
}

const hot = (window as unknown as { claude?: { hot?: Hot } }).claude?.hot;
if (hot?.ready) hot.ready((c) => void boot(c));
else void boot(hot?.data ?? null);
