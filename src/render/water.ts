import * as THREE from 'three';
import { CELL, type Terrain } from '../core/terrain';
import type { Palette } from './palette';
import { shared } from './felt';
import { feltTexture } from './textures';

/** サテンの布でできた池。しわの光沢・スパンコール・波の刺しゅう */
export function buildWater(t: Terrain, pal: Palette): THREE.Mesh | null {
  const S = 4;
  const { nx, nz, x0, z0 } = t;
  const pos: number[] = [];
  const shore: number[] = [];
  const idx: number[] = [];
  const map = new Map<number, number>();
  const vert = (i: number, j: number, level: number): number => {
    const k = j * nx + i;
    const e = map.get(k);
    if (e !== undefined) return e;
    const v = pos.length / 3;
    pos.push(x0 + i * CELL, level, z0 + j * CELL);
    shore.push(t.dWater[k]!);
    map.set(k, v);
    return v;
  };
  for (let j = 0; j + S < nz; j += S) {
    for (let i = 0; i + S < nx; i += S) {
      let min = Infinity;
      let level = 0;
      for (const [u, v] of [[0, 0], [S, 0], [0, S], [S, S], [2, 2]] as const) {
        const k = (j + v) * nx + i + u;
        if (t.dWater[k]! < min) {
          min = t.dWater[k]!;
          level = t.waterLevel[k]!;
        }
      }
      if (min > 1.2) continue;
      const a = vert(i, j, level);
      const b = vert(i + S, j, level);
      const c = vert(i, j + S, level);
      const d = vert(i + S, j + S, level);
      idx.push(a, c, b, b, c, d);
    }
  }
  if (idx.length === 0) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aShore', new THREE.Float32BufferAttribute(shore, 1));
  g.setIndex(idx);
  const m = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const sun = new THREE.Vector3(...pal.sunDir).normalize();
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, {
      uTime: shared.time,
      uFelt: { value: feltTexture() },
      cA: { value: new THREE.Color(pal.water) },
      cB: { value: new THREE.Color(pal.waterDeep) },
      cS: { value: new THREE.Color(pal.waterShine) },
      cH: { value: new THREE.Color(pal.horizon) },
      uSun: { value: sun },
    });
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aShore; varying float vShore; varying vec3 vW;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvShore = aShore; vW = position;');
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying float vShore; varying vec3 vW;
        uniform float uTime; uniform sampler2D uFelt; uniform vec3 cA, cB, cS, cH, uSun;
        float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }`,
      )
      .replace(
        '#include <color_fragment>',
        `
        vec2 P = vW.xz;
        vec3 V = normalize(cameraPosition - vW);
        float n1 = texture2D(uFelt, P * 0.013 + uTime * 0.004).g - 0.5;
        float n2 = texture2D(uFelt, P * 0.031 - uTime * 0.006).g - 0.5;
        // 布のしわ: ゆがんだ帯の傾きを法線にする
        float q1 = dot(P, vec2(0.36, 0.17)) + n1 * 7.0 + uTime * 0.22;
        float q2 = dot(P, vec2(-0.14, 0.42)) + n2 * 6.0 - uTime * 0.17;
        vec2 gd = vec2(0.36, 0.17) * cos(q1) * 0.34 + vec2(-0.14, 0.42) * cos(q2) * 0.3;
        vec3 N = normalize(vec3(-gd.x, 1.0, -gd.y));
        float fres = pow(1.0 - max(dot(N, V), 0.0), 3.0);
        vec3 c = mix(cA, cB, smoothstep(-0.5, -9.0, vShore) * 0.75 + 0.1);
        c *= 0.9 + 0.22 * sin(q1) * 0.5 + 0.16 * sin(q2) * 0.5;
        c = mix(c, cH, fres * 0.55);
        vec3 H = normalize(V + uSun);
        float sp = pow(max(dot(N, H), 0.0), 34.0);
        c += cS * sp * 0.55;
        // 波の刺しゅう
        float fade = smoothstep(0.5, 0.12, fwidth(P.y));
        float row = P.y / 3.4 + 0.16 * sin(P.x * 0.9 + uTime * 0.5);
        float e = abs(fract(row) - 0.5) * 3.4;
        float dash = step(0.45, fract(P.x / 1.5 + floor(row) * 0.37 + uTime * 0.05));
        float keep = step(0.45, h21(vec2(floor(P.x / 6.0 + floor(row) * 0.5), floor(row))));
        c = mix(c, cS, (1.0 - smoothstep(0.05, 0.1, e)) * dash * keep * 0.55 * fade);
        // スパンコール
        vec2 id = floor(P / 0.9);
        vec2 r = (fract(P / 0.9) - 0.5) * 0.9 - (vec2(h21(id), h21(id + 9.1)) - 0.5) * 0.45;
        float tw = pow(max(0.0, sin(uTime * (0.8 + 1.6 * h21(id + 3.3)) + h21(id + 5.0) * 6.28)), 12.0);
        c += cS * (1.0 - smoothstep(0.07, 0.11, length(r))) * tw * step(0.55, h21(id + 1.7)) * 0.9 * smoothstep(0.3, 0.08, fwidth(P.y));
        // 岸の影
        c *= 1.0 - 0.3 * smoothstep(-1.3, 0.1, vShore);
        diffuseColor.rgb = c;`,
      );
  };
  const mesh = new THREE.Mesh(g, m);
  mesh.renderOrder = 1;
  return mesh;
}
