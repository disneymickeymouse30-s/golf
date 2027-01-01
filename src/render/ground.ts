import * as THREE from 'three';
import { clamp01, noise2, smoothstep } from '../core/math';
import { CUP_R } from '../core/physics';
import { CELL, DEEP_FROM, FRINGE, TREE_DIM, type Terrain } from '../core/terrain';
import type { Palette } from './palette';
import { feltTexture } from './textures';

const SUB = 4;

/** 距離を 8bit に詰める。0 の近くほど細かい */
const enc = (d: number): number => {
  const e = d / (Math.abs(d) + 4);
  return Math.round((e * 0.5 + 0.5) * 255);
};

export interface GroundUniforms {
  uCup: { value: THREE.Vector3 };
  /** グリーンの傾き表示の濃さ 0..1 */
  uRead: { value: number };
}

export interface Ground {
  group: THREE.Group;
  uniforms: GroundUniforms;
  /** 遠景の地面の高さ（木や山を置くときに使う） */
  farHeight: (x: number, z: number) => number;
  dispose: () => void;
}

/** 木の影を、太陽の向きに合わせて地面に焼き込む */
function bakeShade(t: Terrain, sun: [number, number, number]): Uint8Array {
  const { nx, nz, x0, z0 } = t;
  const out = new Uint8Array(nx * nz).fill(255);
  const ox = -sun[0] / sun[1];
  const oz = -sun[2] / sun[1];
  const disc = (cx: number, cz: number, r: number, dark: number, soft: number): void => {
    const i0 = Math.max(0, Math.floor((cx - r - soft - x0) / CELL));
    const i1 = Math.min(nx - 1, Math.ceil((cx + r + soft - x0) / CELL));
    const j0 = Math.max(0, Math.floor((cz - r - soft - z0) / CELL));
    const j1 = Math.min(nz - 1, Math.ceil((cz + r + soft - z0) / CELL));
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const d = Math.hypot(x0 + i * CELL - cx, z0 + j * CELL - cz);
        const v = 255 * (1 - dark * (1 - smoothstep(r - soft * 0.5, r + soft, d)));
        const k = j * nx + i;
        if (v < out[k]!) out[k] = v;
      }
    }
  };
  for (const tr of t.trees) {
    const q = TREE_DIM[tr.kind];
    const s = tr.s;
    const n = 7;
    for (let a = 0; a <= n; a++) {
      const u = a / n;
      if (q.canopyR > 0) {
        const h = (q.canopyY + (u * 2 - 1) * q.canopyH) * s;
        const r = (tr.kind === 'cone' ? 1 - u * 0.92 : Math.sqrt(Math.max(0, 1 - (u * 2 - 1) ** 2))) * q.canopyR * s;
        if (r > 0.2) disc(tr.x + ox * h, tr.z + oz * h, r, 0.52, 0.8);
      } else if (q.solidR > 0) {
        disc(tr.x + ox * u * q.solidH * s, tr.z + oz * u * q.solidH * s, q.solidR * s, 0.52, 0.6);
      }
      disc(tr.x + ox * u * q.trunkH * s, tr.z + oz * u * q.trunkH * s, 0.12, 0.35, 0.5);
    }
    if (tr.kind === 'pin') disc(tr.x + ox * 9.4 * s, tr.z + oz * 9.4 * s, 0.85 * s, 0.5, 0.5);
    disc(tr.x, tr.z, Math.max(0.5, q.solidR) * s, 0.3, 1);
  }
  return out;
}

export function buildGround(t: Terrain, pal: Palette): Ground {
  const { nx, nz, x0, z0 } = t;
  const n = nx * nz;
  const a = new Uint8Array(n * 4);
  const b = new Uint8Array(n * 4);
  const shade = bakeShade(t, pal.sunDir);
  for (let k = 0; k < n; k++) {
    a[k * 4] = enc(t.dFairway[k]!);
    a[k * 4 + 1] = enc(t.dGreen[k]!);
    a[k * 4 + 2] = enc(t.dBunker[k]!);
    a[k * 4 + 3] = enc(t.dWater[k]!);
    b[k * 4] = enc(t.dTee[k]!);
    b[k * 4 + 1] = enc(t.dOut[k]!);
    b[k * 4 + 2] = shade[k]!;
    b[k * 4 + 3] = 255;
  }
  const tex = (d: Uint8Array): THREE.DataTexture => {
    const q = new THREE.DataTexture(d, nx, nz, THREE.RGBAFormat);
    q.magFilter = THREE.LinearFilter;
    q.minFilter = THREE.LinearFilter;
    q.needsUpdate = true;
    return q;
  };
  const surfA = tex(a);
  const surfB = tex(b);

  const uniforms: GroundUniforms = {
    uCup: { value: new THREE.Vector3(0, 0, -1) },
    uRead: { value: 0 },
  };
  const mat = groundMaterial(t, pal, surfA, surfB, uniforms);

  // --- 近くの地面: 2m マスを基本に、グリーン・砂・水辺だけ 0.5m に細かくする ---
  const cx = (nx - 1) / SUB;
  const cz = (nz - 1) / SUB;
  const fine = new Uint8Array(cx * cz);
  for (let j = 0; j < cz; j++) {
    for (let i = 0; i < cx; i++) {
      const k = (j * SUB + 2) * nx + i * SUB + 2;
      if (
        t.dGreen[k]! < 7 ||
        Math.abs(t.dBunker[k]!) < 4.5 ||
        Math.abs(t.dWater[k]!) < 4 ||
        t.dTee[k]! < 7
      )
        fine[j * cx + i] = 1;
    }
  }
  const pos: number[] = [];
  const nor: number[] = [];
  const idx: number[] = [];
  const map = new Int32Array(n).fill(-1);
  const vert = (gi: number, gj: number, y?: number): number => {
    const k = gj * nx + gi;
    let v = map[k]!;
    if (v >= 0) return v;
    const x = x0 + gi * CELL;
    const z = z0 + gj * CELL;
    const s = t.sample(x, z);
    const l = 1 / Math.hypot(s.gx, 1, s.gz);
    v = pos.length / 3;
    pos.push(x, y ?? s.h, z);
    nor.push(-s.gx * l, l, -s.gz * l);
    map[k] = v;
    return v;
  };
  const isFine = (i: number, j: number): boolean => i >= 0 && j >= 0 && i < cx && j < cz && fine[j * cx + i] === 1;
  const hAt = (gi: number, gj: number): number => t.sample(x0 + gi * CELL, z0 + gj * CELL).h;
  for (let j = 0; j < cz; j++) {
    for (let i = 0; i < cx; i++) {
      const gi = i * SUB;
      const gj = j * SUB;
      if (!isFine(i, j)) {
        const p = vert(gi, gj);
        const q = vert(gi + SUB, gj);
        const r = vert(gi, gj + SUB);
        const s = vert(gi + SUB, gj + SUB);
        idx.push(p, r, q, q, r, s);
        continue;
      }
      // 粗いマスと接する辺は直線にそろえて、すき間を防ぐ
      const edgeY = (u: number, v: number): number | undefined => {
        const e = u / SUB;
        const f = v / SUB;
        if (v === 0 && u > 0 && u < SUB && !isFine(i, j - 1)) return hAt(gi, gj) * (1 - e) + hAt(gi + SUB, gj) * e;
        if (v === SUB && u > 0 && u < SUB && !isFine(i, j + 1))
          return hAt(gi, gj + SUB) * (1 - e) + hAt(gi + SUB, gj + SUB) * e;
        if (u === 0 && v > 0 && v < SUB && !isFine(i - 1, j)) return hAt(gi, gj) * (1 - f) + hAt(gi, gj + SUB) * f;
        if (u === SUB && v > 0 && v < SUB && !isFine(i + 1, j))
          return hAt(gi + SUB, gj) * (1 - f) + hAt(gi + SUB, gj + SUB) * f;
        return undefined;
      };
      for (let v = 0; v < SUB; v++) {
        for (let u = 0; u < SUB; u++) {
          const p = vert(gi + u, gj + v, edgeY(u, v));
          const q = vert(gi + u + 1, gj + v, edgeY(u + 1, v));
          const r = vert(gi + u, gj + v + 1, edgeY(u, v + 1));
          const s = vert(gi + u + 1, gj + v + 1, edgeY(u + 1, v + 1));
          idx.push(p, r, q, q, r, s);
        }
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setIndex(idx);
  const near = new THREE.Mesh(geo, mat);
  near.receiveShadow = true;

  // --- 遠くの地面: パッチワークの丘が地平線まで続く ---
  const wx = (nx - 1) * CELL;
  const wz = (nz - 1) * CELL;
  const seed = t.def.no * 17;
  const farHeight = (x: number, z: number): number => {
    const ex = Math.max(x0 - x, 0, x - (x0 + wx));
    const ez = Math.max(z0 - z, 0, z - (z0 + wz));
    const d = Math.hypot(ex, ez);
    const rise = smoothstep(0, 260, d);
    return t.base(x, z) + rise * (9 + 15 * (noise2(x / 120, z / 120, seed) * 0.5 + 0.5)) - clamp01(1 - d / 3) * 0.02;
  };
  const far = farMesh(x0, z0, wx, wz, farHeight, mat);

  const group = new THREE.Group();
  group.add(near, far);
  return {
    group,
    uniforms,
    farHeight,
    dispose: () => {
      geo.dispose();
      far.geometry.dispose();
      mat.dispose();
      surfA.dispose();
      surfB.dispose();
    },
  };
}

function farMesh(
  x0: number,
  z0: number,
  wx: number,
  wz: number,
  h: (x: number, z: number) => number,
  mat: THREE.Material,
): THREE.Mesh {
  // 近くの地面の縁から外へ、だんだん大きくなる輪を重ねる
  const rings = [0, 6, 16, 32, 56, 92, 145, 220, 330, 480, 700];
  const per = 30;
  const pos: number[] = [];
  const idx: number[] = [];
  const edge = (k: number, o: number): [number, number] => {
    // 四角形の周を 4*per 分割。角は丸めず、そのまま外へ広げる
    const side = Math.floor(k / per) % 4;
    const u = (k % per) / per;
    const xa = x0 - o;
    const xb = x0 + wx + o;
    const za = z0 - o;
    const zb = z0 + wz + o;
    if (side === 0) return [xa + (xb - xa) * u, za];
    if (side === 1) return [xb, za + (zb - za) * u];
    if (side === 2) return [xb - (xb - xa) * u, zb];
    return [xa, zb - (zb - za) * u];
  };
  const m = per * 4;
  for (const o of rings) {
    for (let k = 0; k < m; k++) {
      const [x, z] = edge(k, o === 0 ? -1.5 : o);
      pos.push(x, h(x, z) - (o === 0 ? 0.25 : 0), z);
    }
  }
  for (let r = 0; r < rings.length - 1; r++) {
    for (let k = 0; k < m; k++) {
      const a = r * m + k;
      const b = r * m + ((k + 1) % m);
      const c = a + m;
      const d = b + m;
      idx.push(a, b, c, b, d, c);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  const mesh = new THREE.Mesh(g, mat);
  mesh.receiveShadow = false;
  return mesh;
}

function groundMaterial(
  t: Terrain,
  pal: Palette,
  surfA: THREE.Texture,
  surfB: THREE.Texture,
  u: GroundUniforms,
): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ color: 0xffffff });
  const col = (h: number): { value: THREE.Color } => ({ value: new THREE.Color(h) });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, {
      uA: { value: surfA },
      uB: { value: surfB },
      uFelt: { value: feltTexture() },
      uGrid: { value: new THREE.Vector4(t.x0, t.z0, 1 / (t.nx * CELL), 1 / (t.nz * CELL)) },
      uTee: { value: new THREE.Vector2(t.tee.x, t.tee.z) },
      uSunXZ: { value: new THREE.Vector2(pal.sunDir[0], pal.sunDir[2]).normalize() },
      uCup: u.uCup,
      uRead: u.uRead,
      cRough: col(pal.rough),
      cRough2: col(pal.rough2),
      cDeep: col(pal.deep),
      cFairA: col(pal.fairA),
      cFairB: col(pal.fairB),
      cFringe: col(pal.fringe),
      cGreen: col(pal.green),
      cGreen2: col(pal.green2),
      cSand: col(pal.sand),
      cSand2: col(pal.sand2),
      cTeeA: col(pal.teeA),
      cTeeB: col(pal.teeB),
      cTape: col(pal.stitch),
      cDeepWater: col(pal.waterDeep),
      cQuilt: { value: pal.quilt.map((q) => new THREE.Color(q)) },
    });
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vW; varying vec3 vWN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvW = position; vWN = normal;');
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vW; varying vec3 vWN;
        uniform sampler2D uA, uB, uFelt;
        uniform vec4 uGrid; uniform vec2 uTee, uSunXZ; uniform vec3 uCup; uniform float uRead;
        uniform vec3 cRough, cRough2, cDeep, cFairA, cFairB, cFringe, cGreen, cGreen2, cSand, cSand2, cTeeA, cTeeB, cTape, cDeepWater;
        uniform vec3 cQuilt[7];
        float gBake = 1.0;
        float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
        vec4 dec(vec4 e) { e = e * 2.0 - 1.0; return 4.0 * e / max(1.0 - abs(e), vec4(0.03)); }
        float cover(float d) { float w = max(fwidth(d), 0.012) * 0.75; return 1.0 - smoothstep(-w, w, d); }
        float stripe(float x, float w) { float f = abs(fract(x) - 0.5) * 2.0; return smoothstep(0.5 - w, 0.5 + w, f); }
        vec3 quilt(vec2 p) {
          p = mat2(0.93, 0.367, -0.367, 0.93) * p;
          float S = 21.0;
          vec2 g = p / S; vec2 id = floor(g); vec2 q = fract(g);
          float h = h21(id + 3.1), k = h21(id + 17.7);
          vec3 c = cQuilt[int(floor(h * 6.999))];
          vec3 c2 = mix(c, vec3(1.0, 0.98, 0.94), 0.5);
          float fw = max(fwidth(p.x), fwidth(p.y));
          float fade = smoothstep(1.5, 0.35, fw);
          vec3 o = c;
          if (k < 0.3) {
            float w = clamp(fw / 3.0, 0.02, 0.5) * 2.0;
            o = mix(c2, c, (stripe(p.x / 3.0, w) + stripe(p.y / 3.0, w)) * 0.5);
          } else if (k < 0.55) {
            vec2 r = (fract(p / 3.5 + vec2(0.0, 0.5 * mod(floor(p.x / 3.5), 2.0))) - 0.5) * 3.5;
            o = mix(c, c2, 1.0 - smoothstep(0.75 - fw, 0.75 + fw, length(r)));
          } else if (k < 0.75) {
            o = mix(c, c2, stripe((p.x + p.y) / 4.2, clamp(fw / 2.1, 0.02, 0.5)) * 0.8);
          }
          o = mix(mix(c, c2, 0.35), o, fade);
          // 縫い代: 継ぎ目を少し沈ませ、その横にステッチ
          vec2 e2 = min(q, 1.0 - q) * S;
          float e = min(e2.x, e2.y);
          float along = e2.x < e2.y ? p.y : p.x;
          o *= 0.72 + 0.28 * smoothstep(0.0, 0.55, e);
          float st = (1.0 - smoothstep(0.1, 0.1 + fw, abs(e - 0.95))) * step(0.36, fract(along / 1.9)) * fade;
          return mix(o, cTape, st * 0.9);
        }`,
      )
      .replace(
        '#include <color_fragment>',
        `
        vec2 P = vW.xz;
        if (distance(P, uCup.xy) < uCup.z) discard;
        vec2 uv = (P - uGrid.xy) * uGrid.zw + 0.5 * vec2(uGrid.z, uGrid.w) * ${CELL.toFixed(2)};
        vec4 A = dec(texture2D(uA, uv));
        vec4 B4 = texture2D(uB, uv);
        vec2 Bd = dec(B4).rg;
        vec2 inb = step(vec2(0.0), uv) * step(uv, vec2(1.0));
        float inside = inb.x * inb.y;
        gBake = mix(1.0, B4.b, inside);
        float dF = A.r, dG = A.g, dB = A.b, dW = A.a, dT = Bd.r, dO = mix(40.0, Bd.g, inside);
        float f1 = texture2D(uFelt, P * 0.31).r - 0.5;
        float f2 = texture2D(uFelt, P * 1.37 + 0.37).r - 0.5;
        // 日の当たる側を少しずらして引き、毛足に立体感を出す
        float emb = (f1 - texture2D(uFelt, P * 0.31 + uSunXZ * 0.0055).r + 0.5) * 1.1
                  + (f2 - texture2D(uFelt, P * 1.37 + 0.37 + uSunXZ * 0.006).r + 0.5) * 0.9;
        float blot = texture2D(uFelt, P * 0.021).g - 0.5;
        float blot2 = texture2D(uFelt, P * 0.09 + 0.2).g - 0.5;
        float fib = f1 * 1.1 + f2 * 1.2 - emb * 0.9;

        // ラフ: けば立った厚手のフェルト
        vec3 c = mix(cRough, cRough2, clamp(0.5 + blot * 1.5 + blot2 * 0.5, 0.0, 1.0));
        c = mix(c, cDeep, smoothstep(${(DEEP_FROM - 1.5).toFixed(1)}, ${(DEEP_FROM + 1.5).toFixed(1)}, dF + blot2 * 2.0) * 0.85);
        c *= 1.0 + fib * 1.15;
        float press = 1.0;

        // コースの外: パッチワーク
        float cO = cover(-dO);
        vec3 qc = quilt(P) * (1.0 + fib * 0.35);
        press *= 1.0 - 0.3 * smoothstep(0.7, 0.0, dO) * step(0.0, dO);
        c = mix(c, qc, cO);

        // フェアウェイ: 刈り跡が帯になった生地
        float cF = cover(dF);
        press *= 1.0 - 0.34 * smoothstep(0.75, 0.0, dF) * (1.0 - cF) * smoothstep(${FRINGE.toFixed(2)}, ${(FRINGE + 0.6).toFixed(2)}, dG);
        vec2 sd = normalize(vec2(0.25, 1.0));
        float band = stripe(dot(P, sd) / 15.0, clamp(fwidth(P.y) / 7.5, 0.015, 0.5));
        vec3 fc = mix(cFairA, cFairB, band) * (1.0 + fib * 0.72 + blot2 * 0.12);
        fc *= 1.0 + 0.1 * smoothstep(-0.5, 0.0, dF);
        c = mix(c, fc, cF);

        // ティー: ギンガムチェック
        float cT = cover(dT);
        press *= 1.0 - 0.34 * smoothstep(0.6, 0.0, dT) * (1.0 - cT);
        vec2 tp = (P - uTee) / 1.5;
        float tw = clamp(max(fwidth(tp.x), fwidth(tp.y)) * 2.0, 0.02, 0.5);
        vec3 tc = mix(cTeeA, cTeeB, (stripe(tp.x, tw) + stripe(tp.y, tw)) * 0.42) * (1.0 + fib * 0.22);
        c = mix(c, tc, cT);

        // カラーとグリーン
        float cR = cover(dG - ${FRINGE.toFixed(2)});
        press *= mix(1.0 - 0.25 * smoothstep(0.5, 0.0, dG - ${FRINGE.toFixed(2)}), 1.0, cR);
        c = mix(c, cFringe * (1.0 + fib * 0.7), cR);
        float cG = cover(dG);
        press *= mix(1.0 - 0.3 * smoothstep(0.45, 0.0, dG) * cR, 1.0, cG);
        vec2 gp = mat2(0.8, 0.6, -0.6, 0.8) * P;
        float chk = abs(stripe(gp.x / 5.0, 0.03) - stripe(gp.y / 5.0, 0.03));
        float weave = texture2D(uFelt, P * 0.45).b - 0.5;
        vec3 gc = mix(cGreen, cGreen2, chk) * (1.0 + fib * 0.34 + weave * 0.06);
        gc *= 1.0 + 0.08 * smoothstep(-0.4, 0.0, dG);
        if (uRead > 0.01) {
          // 傾き読み: 急なところほど暖色、等高線は 4cm ごとの糸
          float sl = length(vWN.xz) / max(vWN.y, 0.2);
          vec3 heat = mix(vec3(0.35, 0.72, 0.95), vec3(0.98, 0.83, 0.35), smoothstep(0.012, 0.035, sl));
          heat = mix(heat, vec3(0.95, 0.42, 0.34), smoothstep(0.035, 0.07, sl));
          gc = mix(gc, gc * 0.45 + heat * 0.5, uRead * 0.5);
          float hy = vW.y / 0.04;
          float lw = fwidth(hy);
          float ln = 1.0 - smoothstep(lw * 0.6, lw * 1.5, abs(fract(hy + 0.5) - 0.5));
          gc = mix(gc, vec3(1.0), ln * uRead * 0.4 * smoothstep(0.7, 0.25, lw));
        }
        c = mix(c, gc, cG);

        // バンカー: うねのある生地（コーデュロイ）を一段下げて縫いつけた見た目
        float cB = cover(dB);
        vec2 bd = normalize(vec2(1.0, 0.35));
        float ridge = sin(dot(P, bd) * 15.0);
        float rf = smoothstep(0.35, 0.06, fwidth(dot(P, bd)));
        vec3 bc = mix(cSand2, cSand, 0.62 + 0.38 * ridge * rf) * (1.0 + fib * 0.2 + blot2 * 0.12);
        bc *= 1.0 - 0.3 * smoothstep(-1.1, 0.0, dB);
        press = mix(press, 1.0, cB);
        c = mix(c, bc, cB);

        // 池のふち: 白いバイアステープ
        float cTp = cover(dW - 0.75);
        vec3 tape = cTape * (0.93 + fib * 0.18);
        tape *= 0.86 + 0.14 * smoothstep(0.0, 0.2, dW) * smoothstep(0.75, 0.5, dW);
        press *= mix(1.0 - 0.25 * smoothstep(0.5, 0.0, dW - 0.75), 1.0, cTp);
        c = mix(c, tape, cTp);
        c = mix(c, cDeepWater * 0.8, cover(dW));

        // カップのまわりの落ち着いた影
        float dc = distance(P, uCup.xy);
        press *= 1.0 - 0.25 * smoothstep(uCup.z + 0.09, uCup.z, dc) * step(0.0, uCup.z);
        diffuseColor.rgb = c * press;`,
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        reflectedLight.directDiffuse *= gBake;
        reflectedLight.indirectDiffuse *= 0.82 + 0.18 * gBake;`,
      );
  };
  u.uCup.value.z = CUP_R;
  return m;
}
