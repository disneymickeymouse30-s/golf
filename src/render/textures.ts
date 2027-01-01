import * as THREE from 'three';
import { makeRng } from '../core/math';

const canvas = (w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] => {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d', { willReadFrequently: true })!];
};

/** 短い繊維をたくさん重ねた、つなぎ目のない濃淡 */
function fibres(size: number, seed: number, count: number, len: number, width: number, alpha: number): Uint8ClampedArray {
  const [, g] = canvas(size, size);
  const rng = makeRng(seed);
  g.fillStyle = '#808080';
  g.fillRect(0, 0, size, size);
  g.lineCap = 'round';
  for (let i = 0; i < count; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const a = rng() * Math.PI * 2;
    const l = len * (0.5 + rng());
    const bend = (rng() - 0.5) * l * 0.9;
    const dx = Math.cos(a) * l;
    const dy = Math.sin(a) * l;
    g.strokeStyle = rng() < 0.5 ? `rgba(255,255,255,${alpha})` : `rgba(0,0,0,${alpha * 0.9})`;
    g.lineWidth = width * (0.6 + rng() * 0.8);
    for (const ox of [-size, 0, size]) {
      if (x + ox + l < 0 || x + ox - l > size) continue;
      for (const oy of [-size, 0, size]) {
        if (y + oy + l < 0 || y + oy - l > size) continue;
        g.beginPath();
        g.moveTo(x + ox, y + oy);
        g.quadraticCurveTo(x + ox + dx / 2 - dy * (bend / l), y + oy + dy / 2 + dx * (bend / l), x + ox + dx, y + oy + dy);
        g.stroke();
      }
    }
  }
  return g.getImageData(0, 0, size, size).data;
}

/** くり返しても継ぎ目が出ない、ぼんやりしたムラ */
function blotch(size: number, seed: number): Float32Array {
  const out = new Float32Array(size * size);
  const rng = makeRng(seed);
  for (const [n, amp] of [
    [4, 0.5],
    [9, 0.3],
    [23, 0.2],
  ] as const) {
    const grid = Float32Array.from({ length: n * n }, () => rng() * 2 - 1);
    for (let y = 0; y < size; y++) {
      const v = (y / size) * n;
      const j = Math.floor(v);
      const fv = v - j;
      const sv = fv * fv * (3 - 2 * fv);
      for (let x = 0; x < size; x++) {
        const u = (x / size) * n;
        const i = Math.floor(u);
        const fu = u - i;
        const su = fu * fu * (3 - 2 * fu);
        const a = grid[j * n + i]!;
        const b = grid[j * n + ((i + 1) % n)]!;
        const c = grid[((j + 1) % n) * n + i]!;
        const d = grid[((j + 1) % n) * n + ((i + 1) % n)]!;
        out[y * size + x]! += amp * ((a + (b - a) * su) * (1 - sv) + (c + (d - c) * su) * sv);
      }
    }
  }
  return out;
}

let felt: THREE.DataTexture | null = null;

/**
 * 全素材で共有する布のテクスチャ。
 * R = フェルトの繊維, G = 大きなムラ, B = 平織りの目, A = 短い毛の粒
 */
export function feltTexture(): THREE.DataTexture {
  if (felt) return felt;
  const size = 512;
  const long = fibres(size, 11, 5200, 26, 1.5, 0.16);
  const fine = fibres(size, 23, 9000, 9, 1.1, 0.2);
  const blot = blotch(size, 5);
  const rng = makeRng(77);
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const k = y * size + x;
      data[k * 4] = Math.round(long[k * 4]! * 0.55 + fine[k * 4]! * 0.45);
      data[k * 4 + 1] = Math.round(127.5 + 127 * Math.max(-1, Math.min(1, blot[k]! * 1.3)));
      const wx = Math.sin((x / size) * Math.PI * 2 * 64);
      const wy = Math.sin((y / size) * Math.PI * 2 * 64);
      const over = ((Math.floor((x / size) * 64) + Math.floor((y / size) * 64)) & 1) === 0;
      data[k * 4 + 2] = Math.round(128 + 60 * (over ? Math.abs(wx) : Math.abs(wy)) + (rng() - 0.5) * 30 - 30);
      data[k * 4 + 3] = Math.round(rng() * 255);
    }
  }
  felt = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  felt.wrapS = felt.wrapT = THREE.RepeatWrapping;
  felt.magFilter = THREE.LinearFilter;
  felt.minFilter = THREE.LinearMipmapLinearFilter;
  felt.generateMipmaps = true;
  felt.anisotropy = 4;
  felt.needsUpdate = true;
  return felt;
}

/** 2D で描いた絵をテクスチャにする */
export function drawTexture(
  w: number,
  h: number,
  draw: (g: CanvasRenderingContext2D, w: number, h: number) => void,
): THREE.CanvasTexture {
  const [c, g] = canvas(w, h);
  draw(g, w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** 肉球マークを描く（オリジナルの意匠。ロゴ・旗・ボールで共通） */
export function drawPaw(g: CanvasRenderingContext2D, x: number, y: number, s: number, color: string): void {
  g.fillStyle = color;
  const dot = (dx: number, dy: number, rx: number, ry: number, rot = 0): void => {
    g.beginPath();
    g.ellipse(x + dx * s, y + dy * s, rx * s, ry * s, rot, 0, Math.PI * 2);
    g.fill();
  };
  dot(-0.4, 0.34, 0.42, 0.4, 0.4);
  dot(0.4, 0.34, 0.42, 0.4, -0.4);
  dot(0, 0.14, 0.5, 0.46);
  dot(-0.92, -0.18, 0.24, 0.32, -0.5);
  dot(-0.36, -0.68, 0.26, 0.35, -0.12);
  dot(0.36, -0.68, 0.26, 0.35, 0.12);
  dot(0.92, -0.18, 0.24, 0.32, 0.5);
}
