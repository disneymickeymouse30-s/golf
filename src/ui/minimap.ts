import { clamp, hash2 } from '../core/math';
import type { Terrain } from '../core/terrain';
import type { Palette } from '../render/palette';

const rgb = (h: number): [number, number, number] => [(h >> 16) & 255, (h >> 8) & 255, h & 255];

interface P {
  x: number;
  z: number;
}

/** 上から見た小さなコース図。グリーンの上では、カップのまわりを大きく見せる */
export class MiniMap {
  readonly canvas = document.createElement('canvas');
  private readonly g: CanvasRenderingContext2D;
  private img: HTMLCanvasElement | null = null;
  private cx = 0;
  private cz = 0;
  private yaw = 0;
  private k = 1;
  private w = 74;
  private h = 148;
  private dpr = 2;
  private key = '';

  constructor() {
    this.g = this.canvas.getContext('2d')!;
    this.canvas.className = 'mapcv';
  }

  /** コースを1回だけ塗っておく。area を渡すと、そのまわりを yaw が上になるように写す */
  load(t: Terrain, pal: Palette, w: number, h: number, area?: P & { yaw: number; r: number }): void {
    this.w = w;
    this.h = h;
    this.key = '';
    this.dpr = Math.min(3, Math.max(2, window.devicePixelRatio || 1));
    this.canvas.width = w * this.dpr;
    this.canvas.height = h * this.dpr;
    this.canvas.style.width = `${w}px`;
    this.canvas.style.height = `${h}px`;
    if (area) {
      this.cx = area.x;
      this.cz = area.z;
      this.yaw = area.yaw;
      this.k = Math.min(h / (area.r * 2), w / 5);
    } else {
      // プレーする範囲だけを切り出す
      let ax = Infinity;
      let bx = -Infinity;
      let az = Infinity;
      let bz = -Infinity;
      for (const p of t.line) {
        ax = Math.min(ax, p.x);
        bx = Math.max(bx, p.x);
        az = Math.min(az, p.z);
        bz = Math.max(bz, p.z);
      }
      ax -= 34;
      bx += 34;
      az -= 24;
      bz += 14;
      this.cx = (ax + bx) / 2;
      this.cz = (az + bz) / 2;
      this.yaw = 0;
      this.k = Math.min(w / (bx - ax), h / (bz - az));
    }
    const q = area ? 1.5 : 2;
    const W = Math.round(w * q);
    const H = Math.round(h * q);
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const g = c.getContext('2d')!;
    const im = g.createImageData(W, H);
    const col = {
      tee: rgb(pal.teeB),
      fairway: rgb(pal.fairA),
      rough: rgb(pal.rough),
      deep: rgb(pal.deep),
      bunker: rgb(pal.sand),
      green: rgb(pal.green),
      fringe: rgb(pal.fringe),
      water: rgb(pal.water),
    };
    const s = Math.sin(this.yaw);
    const co = Math.cos(this.yaw);
    for (let j = 0; j < H; j++) {
      for (let i = 0; i < W; i++) {
        const u = ((i + 0.5) / q - w / 2) / this.k;
        const v = ((j + 0.5) / q - h / 2) / this.k;
        const x = this.cx + u * co - v * s;
        const z = this.cz + u * s + v * co;
        const f = t.surface(x, z);
        const o = (j * W + i) * 4;
        if (f === 'ob') {
          im.data[o + 3] = 0;
          continue;
        }
        const a = col[f];
        // 高いほど明るい、うすい陰影
        const lit = area ? 1 + clamp((t.height(x, z) - t.height(this.cx, this.cz)) * 0.28, -0.2, 0.2) + (hash2(i, j) - 0.5) * 0.03 : 1;
        im.data[o] = a[0] * lit;
        im.data[o + 1] = a[1] * lit;
        im.data[o + 2] = a[2] * lit;
        im.data[o + 3] = 255;
      }
    }
    g.putImageData(im, 0, 0);
    if (!area) {
      g.fillStyle = 'rgba(24,58,34,.55)';
      for (const tr of t.trees) {
        if (t.distOut(tr.x, tr.z) > 0) continue;
        const [x, y] = this.p(tr.x, tr.z);
        g.beginPath();
        g.arc(x * q, y * q, Math.max(1.6, 2.2 * tr.s * this.k * q), 0, 7);
        g.fill();
      }
    }
    this.img = c;
  }

  private p(x: number, z: number): [number, number] {
    const dx = x - this.cx;
    const dz = z - this.cz;
    const s = Math.sin(this.yaw);
    const c = Math.cos(this.yaw);
    return [this.w / 2 + (dx * c + dz * s) * this.k, this.h / 2 + (-dx * s + dz * c) * this.k];
  }

  draw(ball: P, pin: P, aim: P | null, view: number | null, path: readonly number[] | null = null): void {
    const key = [ball.x, ball.z, pin.x, pin.z, aim?.x, aim?.z, view, path?.length, path?.[path.length - 1]].map((v) => (typeof v === 'number' ? v.toFixed(2) : '')).join();
    if (key === this.key) return;
    this.key = key;
    const g = this.g;
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    g.clearRect(0, 0, this.w, this.h);
    if (!this.img) return;
    g.drawImage(this.img, 0, 0, this.w, this.h);
    const [bx, by] = this.p(ball.x, ball.z);
    const [px, py] = this.p(pin.x, pin.z);
    if (view !== null) {
      g.fillStyle = 'rgba(255,255,255,.24)';
      g.beginPath();
      g.moveTo(bx, by);
      const r = 40;
      const a = view - this.yaw;
      g.lineTo(bx + Math.sin(a - 0.24) * r, by - Math.cos(a - 0.24) * r);
      g.lineTo(bx + Math.sin(a + 0.24) * r, by - Math.cos(a + 0.24) * r);
      g.fill();
    }
    g.strokeStyle = '#fff';
    g.lineWidth = 1.6;
    if (path) {
      g.beginPath();
      for (let i = 0; i < path.length; i += 2) {
        const [x, y] = this.p(path[i]!, path[i + 1]!);
        if (i === 0) g.moveTo(x, y);
        else g.lineTo(x, y);
      }
      g.stroke();
      // カップ
      g.fillStyle = '#4b352b';
      g.beginPath();
      g.arc(px, py, Math.max(2.6, 0.16 * this.k), 0, 7);
      g.fill();
    }
    if (aim) {
      const [ax, ay] = this.p(aim.x, aim.z);
      g.setLineDash([4, 2.5]);
      g.beginPath();
      g.moveTo(bx, by);
      g.lineTo(ax, ay);
      g.stroke();
      g.setLineDash([]);
      g.beginPath();
      g.arc(ax, ay, 4, 0, 7);
      g.stroke();
    }
    g.strokeStyle = '#4b352b';
    g.lineWidth = 1.6;
    g.beginPath();
    g.moveTo(px, py);
    g.lineTo(px, py - 11);
    g.stroke();
    g.fillStyle = '#ef4f40';
    g.beginPath();
    g.moveTo(px, py - 12);
    g.lineTo(px + 8, py - 9);
    g.lineTo(px, py - 6);
    g.fill();
    g.fillStyle = '#fff';
    g.strokeStyle = '#4b352b';
    g.lineWidth = 1.4;
    g.beginPath();
    g.arc(clamp(bx, 3, this.w - 3), clamp(by, 3, this.h - 3), 3.2, 0, 7);
    g.fill();
    g.stroke();
  }
}
