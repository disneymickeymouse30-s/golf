import * as THREE from 'three';
import { drawPaw, drawTexture } from './textures';

export type Bit = 'cotton' | 'chip' | 'paw' | 'heart' | 'star' | 'bead' | 'sweat' | 'note' | 'ring' | 'spark' | 'thread' | 'sand';
const TILES: Bit[] = ['cotton', 'chip', 'paw', 'heart', 'star', 'bead', 'sweat', 'note', 'ring', 'spark', 'thread', 'sand'];

interface P {
  kind: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  g: number;
  drag: number;
  rot: number;
  vr: number;
  flip: number;
  s0: number;
  s1: number;
  t: number;
  life: number;
  c: THREE.Color;
  floor: number;
}

export interface Spray {
  kind: Bit | Bit[];
  n: number;
  at: THREE.Vector3;
  /** 出る範囲の半径 */
  spread?: number;
  /** 初速（上向き・外向き） */
  up?: number;
  out?: number;
  dir?: { x: number; z: number; k: number };
  g?: number;
  drag?: number;
  size?: number;
  grow?: number;
  life?: number;
  colors: readonly number[];
  spin?: number;
  flutter?: boolean;
  floor?: number;
}

const MAX = 420;

/** 綿・紙ふぶき・ハートなどの小さな飾り。1回の描画でまとめて出す */
export class Fx {
  readonly mesh: THREE.Mesh;
  private readonly list: P[] = [];
  private readonly at = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4);
  private readonly info = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4);
  private readonly col = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 3), 3);
  private readonly geo = new THREE.InstancedBufferGeometry();
  private readonly uMin = { value: 0.002 };

  constructor() {
    const q = new THREE.PlaneGeometry(1, 1);
    this.geo.index = q.index;
    this.geo.setAttribute('position', q.attributes.position!);
    this.geo.setAttribute('uv', q.attributes.uv!);
    this.geo.setAttribute('aAt', this.at);
    this.geo.setAttribute('aInfo', this.info);
    this.geo.setAttribute('aCol', this.col);
    this.geo.instanceCount = 0;
    const S = 64;
    const atlas = drawTexture(S * 4, S * 3, (g) => {
      TILES.forEach((k, i) => {
        g.save();
        g.translate((i % 4) * S + S / 2, Math.floor(i / 4) * S + S / 2);
        g.fillStyle = '#fff';
        g.strokeStyle = '#fff';
        g.lineCap = g.lineJoin = 'round';
        switch (k) {
          case 'cotton':
            for (const [x, y, r] of [[0, 0, 17], [-13, 5, 11], [13, 4, 12], [-6, -11, 11], [8, -10, 12]] as const) {
              g.beginPath();
              g.arc(x, y, r, 0, 7);
              g.fill();
            }
            break;
          case 'chip':
            g.fillRect(-17, -11, 34, 22);
            break;
          case 'paw':
            drawPaw(g, 0, 3, 23, '#fff');
            break;
          case 'heart':
            g.beginPath();
            g.moveTo(0, 20);
            g.bezierCurveTo(-34, -4, -20, -30, 0, -12);
            g.bezierCurveTo(20, -30, 34, -4, 0, 20);
            g.fill();
            break;
          case 'star':
            g.beginPath();
            for (let a = 0; a < 10; a++) {
              const r = a & 1 ? 11 : 25;
              g.lineTo(Math.sin((a * Math.PI) / 5) * r, -Math.cos((a * Math.PI) / 5) * r);
            }
            g.closePath();
            g.fill();
            g.lineWidth = 5;
            g.stroke();
            break;
          case 'bead':
            g.beginPath();
            g.arc(0, 0, 19, 0, 7);
            g.arc(0, 0, 7, 0, 7, true);
            g.fill();
            break;
          case 'sweat':
            g.beginPath();
            g.moveTo(0, -24);
            g.bezierCurveTo(8, -6, 16, 2, 16, 10);
            g.arc(0, 10, 16, 0, Math.PI);
            g.bezierCurveTo(-16, 2, -8, -6, 0, -24);
            g.fill();
            break;
          case 'note':
            g.beginPath();
            g.ellipse(-7, 15, 11, 8, -0.4, 0, 7);
            g.fill();
            g.lineWidth = 6;
            g.beginPath();
            g.moveTo(2, 13);
            g.lineTo(2, -22);
            g.quadraticCurveTo(4, -10, 18, -8);
            g.stroke();
            break;
          case 'ring':
            g.lineWidth = 5;
            g.beginPath();
            g.arc(0, 0, 26, 0, 7);
            g.stroke();
            break;
          case 'spark':
            g.beginPath();
            for (let a = 0; a < 8; a++) {
              const r = a & 1 ? 5 : 28;
              g.lineTo(Math.sin((a * Math.PI) / 4) * r, -Math.cos((a * Math.PI) / 4) * r);
            }
            g.closePath();
            g.fill();
            break;
          case 'thread':
            g.lineWidth = 6;
            g.beginPath();
            g.moveTo(-24, 10);
            g.bezierCurveTo(-10, -24, 4, 26, 24, -12);
            g.stroke();
            break;
          case 'sand':
            g.beginPath();
            g.arc(0, 0, 13, 0, 7);
            g.fill();
            break;
        }
        g.restore();
      });
    });
    this.mesh = new THREE.Mesh(
      this.geo,
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        uniforms: { uTex: { value: atlas }, uMin: this.uMin },
        vertexShader: `
          attribute vec4 aAt; attribute vec4 aInfo; attribute vec3 aCol;
          varying vec2 vUv; varying vec4 vC; uniform float uMin;
          void main() {
            float k = aInfo.x;
            vUv = (vec2(mod(k, 4.0), 2.0 - floor(k / 4.0)) + uv) / vec2(4.0, 3.0);
            vC = vec4(aCol, aInfo.w);
            vec4 mv = viewMatrix * vec4(aAt.xyz, 1.0);
            float s = max(aAt.w, -mv.z * uMin);
            float c = cos(aInfo.y), n = sin(aInfo.y);
            vec2 p = position.xy * vec2(aInfo.z, 1.0);
            mv.xy += vec2(p.x * c - p.y * n, p.x * n + p.y * c) * s;
            gl_Position = projectionMatrix * mv;
          }`,
        fragmentShader: `
          varying vec2 vUv; varying vec4 vC; uniform sampler2D uTex;
          void main() {
            float a = texture2D(uTex, vUv).a * vC.a;
            if (a < 0.02) discard;
            gl_FragColor = vec4(vC.rgb, a);
            #include <colorspace_fragment>
          }`,
      }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 8;
  }

  spray(s: Spray): void {
    const kinds = Array.isArray(s.kind) ? s.kind : [s.kind];
    for (let i = 0; i < s.n; i++) {
      if (this.list.length >= MAX) this.list.shift();
      const a = Math.random() * Math.PI * 2;
      const r = Math.sqrt(Math.random());
      const out = (s.out ?? 0) * (0.5 + Math.random() * 0.7);
      const size = (s.size ?? 0.1) * (0.7 + Math.random() * 0.6);
      const k = s.dir ? s.dir.k * (0.6 + Math.random() * 0.8) : 0;
      this.list.push({
        kind: TILES.indexOf(kinds[Math.floor(Math.random() * kinds.length)]!),
        x: s.at.x + Math.cos(a) * r * (s.spread ?? 0),
        y: s.at.y,
        z: s.at.z + Math.sin(a) * r * (s.spread ?? 0),
        vx: Math.cos(a) * out + (s.dir?.x ?? 0) * k,
        vy: (s.up ?? 0) * (0.6 + Math.random() * 0.6),
        vz: Math.sin(a) * out + (s.dir?.z ?? 0) * k,
        g: s.g ?? 9,
        drag: s.drag ?? 0.6,
        rot: (Math.random() - 0.5) * (s.spin ?? 0) * 2,
        vr: (Math.random() - 0.5) * (s.spin ?? 0) * 2,
        flip: s.flutter ? 3 + Math.random() * 7 : 0,
        s0: size,
        s1: size * (s.grow ?? 1),
        t: -Math.random() * 0.06,
        life: (s.life ?? 1) * (0.7 + Math.random() * 0.5),
        c: new THREE.Color(s.colors[Math.floor(Math.random() * s.colors.length)]!),
        floor: s.floor ?? -1e9,
      });
    }
  }

  clear(): void {
    this.list.length = 0;
  }

  update(dt: number, px: number): void {
    this.uMin.value = px * 2;
    let n = 0;
    for (let i = this.list.length - 1; i >= 0; i--) {
      const p = this.list[i]!;
      p.t += dt;
      if (p.t >= p.life) {
        this.list.splice(i, 1);
        continue;
      }
      if (p.t > 0) {
        const k = Math.exp(-p.drag * dt);
        p.vy -= p.g * dt;
        p.vx *= k;
        p.vy *= k;
        p.vz *= k;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
        if (p.y < p.floor) {
          p.y = p.floor;
          p.vx *= 0.4;
          p.vz *= 0.4;
          p.vy = 0;
          p.vr = 0;
        }
        p.rot += p.vr * dt;
      }
    }
    for (const p of this.list) {
      const u = Math.max(0, p.t) / p.life;
      this.at.setXYZW(n, p.x, p.y, p.z, p.s0 + (p.s1 - p.s0) * u);
      this.info.setXYZW(n, p.kind, p.rot, p.flip ? Math.cos(p.t * p.flip) : 1, p.t < 0 ? 0 : Math.min(1, (1 - u) * 3) * Math.min(1, u * 14 + 0.2));
      this.col.setXYZ(n, p.c.r, p.c.g, p.c.b);
      n++;
    }
    this.geo.instanceCount = n;
    this.mesh.visible = n > 0;
    if (n > 0) {
      this.at.needsUpdate = true;
      this.info.needsUpdate = true;
      this.col.needsUpdate = true;
    }
  }
}
