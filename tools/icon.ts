// ホーム画面のアイコンの絵。ゲームのパグをそのまま描き、フェルトのワッペンのように縁どる。
import * as THREE from 'three';
import { Pug } from '../src/render/pug/pug';

type G = CanvasRenderingContext2D;
const N = 1024;

const canvas = (w: number, h = w): [HTMLCanvasElement, G] => {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
};

/** 背景が透明のパグ（2048角） */
function pugPicture(): HTMLCanvasElement {
  const r = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
  r.setPixelRatio(1);
  r.setSize(N * 2, N * 2, false);
  const scene = new THREE.Scene();
  const sun = new THREE.DirectionalLight(0xfff2dc, 2.7);
  sun.position.set(-2.2, 4, 4);
  const rim = new THREE.DirectionalLight(0xffffff, 1.3);
  rim.position.set(3, 2, -2);
  scene.add(sun, rim, new THREE.HemisphereLight(0xffffff, 0xe8c9a0, 2.1));
  const pug = new Pug({ coat: 'fawn', hat: 'visor', wear: 'argyle' });
  pug.play('sit');
  scene.add(pug.root);
  for (let i = 0; i < 90; i++) pug.update(1 / 60);
  const cam = new THREE.PerspectiveCamera(16, 1, 0.1, 50);
  cam.position.set(0, 0.658, 5.1);
  cam.lookAt(0, 0.558, 0);
  r.render(scene, cam);
  const [c, g] = canvas(N * 2);
  g.drawImage(r.domElement, 0, 0);
  r.dispose();
  return c;
}

let seed = 7;
const rnd = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;

/** いまの切り抜きの中に、フェルトの毛羽を散らす */
function fuzz(g: G, n: number): void {
  for (let i = 0; i < n; i++) {
    const x = rnd() * N;
    const y = rnd() * N;
    const a = rnd() * 6.3;
    const l = 8 + rnd() * 22;
    g.strokeStyle = rnd() < 0.5 ? 'rgba(255,255,255,.13)' : 'rgba(20,40,60,.07)';
    g.lineWidth = 1 + rnd() * 1.6;
    g.beginPath();
    g.moveTo(x, y);
    g.quadraticCurveTo(x + Math.cos(a) * l, y + Math.sin(a) * l, x + Math.cos(a + 0.9) * l * 1.5, y + Math.sin(a + 0.9) * l * 1.5);
    g.stroke();
  }
}

/** フェルトを1枚重ねる（影・毛羽・縫い目つき） */
function patch(g: G, path: Path2D, color: string, stitch?: Path2D): void {
  g.save();
  g.shadowColor = 'rgba(40,30,40,.38)';
  g.shadowBlur = 22;
  g.shadowOffsetY = 9;
  g.fillStyle = color;
  g.fill(path);
  g.restore();
  g.save();
  g.clip(path);
  fuzz(g, 2600);
  g.restore();
  if (!stitch) return;
  g.save();
  g.lineCap = 'round';
  g.lineWidth = 9;
  g.setLineDash([30, 24]);
  g.strokeStyle = 'rgba(255,248,230,.95)';
  g.stroke(stitch);
  g.restore();
}

/** k=パグの大きさ。丸く切り抜かれる Android 用は小さめにする */
function icon(pug: HTMLCanvasElement, k: number): HTMLCanvasElement {
  seed = 7;
  const [c, g] = canvas(N);
  const all = new Path2D();
  all.rect(-60, -60, N + 120, N + 120);
  patch(g, all, '#62bfd8');
  g.translate(N / 2, N / 2);
  g.scale(k, k);
  g.translate(-N / 2, -N / 2);

  // 丘
  const hill = (y: number): Path2D => new Path2D(`M-300 ${y + 90} Q120 ${y - 70} 560 ${y} T1400 ${y - 30} V1500 H-300Z`);
  patch(g, hill(650), '#8fce62', hill(688));

  // 旗（頭のうしろから立つ）
  g.save();
  g.translate(806, 560);
  g.rotate(0.1);
  const pole = new Path2D();
  pole.roundRect(-10, -510, 20, 560, 10);
  patch(g, pole, '#fff6e0');
  patch(g, new Path2D('M-6 -500 Q-120 -480 -232 -412 Q-120 -350 -6 -318Z'), '#ea5b4b', new Path2D('M-30 -470 Q-110 -452 -182 -412 Q-110 -372 -30 -350Z'));
  g.restore();

  // パグ。クリーム色のフェルトで縁どる
  const s = 0.845;
  const [body, b] = canvas(N * 2);
  b.translate(N, N);
  b.rotate(-0.055);
  b.drawImage(pug, -N * s, (-740 * s) * 1, N * 2 * s, N * 2 * s);
  const [edge, e] = canvas(N * 2);
  for (let i = 0; i < 48; i++) {
    const a = (i / 48) * Math.PI * 2;
    e.drawImage(body, Math.cos(a) * 21, Math.sin(a) * 21);
  }
  e.globalCompositeOperation = 'source-in';
  e.fillStyle = '#fff6e0';
  e.fillRect(0, 0, N * 2, N * 2);
  const ox = N / 2 - N;
  const oy = 618 - N;
  g.save();
  g.shadowColor = 'rgba(40,30,40,.42)';
  g.shadowBlur = 30;
  g.shadowOffsetY = 12;
  g.drawImage(edge, ox, oy);
  g.restore();
  g.drawImage(body, ox, oy);
  return c;
}

/** 名前 → PNG(data URL) */
export function icons(): Record<string, string> {
  const pug = pugPicture();
  const full = icon(pug, 1);
  const mask = icon(pug, 0.8);
  const at = (src: HTMLCanvasElement, n: number): string => {
    // 半分ずつ縮めて、毛並みのちらつきを防ぐ
    let cur = src;
    while (cur.width / 2 >= n) {
      const [h, hg] = canvas(cur.width / 2);
      hg.drawImage(cur, 0, 0, h.width, h.width);
      cur = h;
    }
    const [o, og] = canvas(n);
    og.imageSmoothingQuality = 'high';
    og.drawImage(cur, 0, 0, n, n);
    return o.toDataURL('image/png');
  };
  return {
    'icon-1024': at(full, 1024),
    'icon-512': at(full, 512),
    'icon-192': at(full, 192),
    'apple-touch-icon': at(full, 180),
    'favicon-32': at(full, 32),
    'maskable-512': at(mask, 512),
  };
}
