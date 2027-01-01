import * as THREE from 'three';
import { makeRng, noise2 } from '../core/math';
import { build, lumpy } from './geo';
import { feltMaterial, shared } from './felt';
import type { Palette } from './palette';
import { feltTexture } from './textures';

export interface Sky {
  group: THREE.Group;
  update: (camera: THREE.Vector3) => void;
}

/** 空の布・フェルトの太陽・糸でつった綿雲・切り絵の丘 */
export function buildSky(pal: Palette, seed: number, center: { x: number; z: number }): Sky {
  const group = new THREE.Group();
  const follow = new THREE.Group();
  group.add(follow);

  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(1500, 32, 20, 0, Math.PI * 2, 0, Math.PI * 0.62),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        cT: { value: new THREE.Color(pal.skyTop) },
        cM: { value: new THREE.Color(pal.skyMid) },
        cH: { value: new THREE.Color(pal.horizon) },
        cS: { value: new THREE.Color(pal.sun) },
        uSun: { value: new THREE.Vector3(...pal.sunDir).normalize() },
        uNight: { value: pal.night ? 1 : 0 },
        uFelt: { value: feltTexture() },
        uTime: shared.time,
      },
      vertexShader: `varying vec3 vD; void main() { vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `
        varying vec3 vD; uniform vec3 cT, cM, cH, cS, uSun; uniform float uNight, uTime; uniform sampler2D uFelt;
        float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
        void main() {
          vec3 d = normalize(vD);
          float y = clamp(d.y, 0.0, 1.0);
          vec3 c = mix(cH, cM, smoothstep(0.0, 0.26, y));
          c = mix(c, cT, smoothstep(0.18, 0.78, y));
          float s = max(dot(d, uSun), 0.0);
          c += cS * (pow(s, 6.0) * 0.16 + pow(s, 40.0) * 0.22) * (1.0 - 0.6 * uNight);
          vec2 uv = vec2(atan(d.x, d.z) * 5.0, d.y * 7.0);
          c *= 1.0 + (texture2D(uFelt, uv * 0.9).b - 0.5) * 0.035 + (texture2D(uFelt, uv * 0.35).g - 0.5) * 0.05;
          if (uNight > 0.5) {
            vec2 g = vec2(atan(d.x, d.z) * 26.0, d.y * 34.0); vec2 id = floor(g); vec2 q = fract(g) - 0.5;
            float on = step(0.86, h21(id));
            float tw = 0.6 + 0.4 * sin(uTime * 1.7 + h21(id + 3.0) * 6.28);
            float r = abs(q.x) + abs(q.y);
            c += vec3(1.0, 0.95, 0.8) * on * tw * (1.0 - smoothstep(0.1, 0.2, r)) * smoothstep(0.05, 0.3, y);
          }
          gl_FragColor = vec4(c, 1.0);
          #include <colorspace_fragment>
        }`,
    }),
  );
  dome.renderOrder = -10;
  dome.frustumCulled = false;
  follow.add(dome);

  // 太陽（夜は月）: 丸いフェルトに、糸の光
  const sunMat = new THREE.MeshBasicMaterial({ color: pal.sun, fog: false });
  const sun = new THREE.Group();
  sun.add(new THREE.Mesh(new THREE.CircleGeometry(70, 40), sunMat));
  const rayMat = new THREE.MeshBasicMaterial({ color: pal.stitch, fog: false });
  const ring = new THREE.InstancedMesh(new THREE.PlaneGeometry(11, 3), rayMat, pal.night ? 18 : 40);
  const m4 = new THREE.Matrix4();
  for (let i = 0; i < ring.count; i++) {
    const long = !pal.night && i >= 24;
    const k = long ? (i - 24) / 16 : i / (pal.night ? 18 : 24);
    const a = k * Math.PI * 2;
    const r = long ? 96 : 60;
    m4.makeRotationZ(long ? a : a + Math.PI / 2);
    m4.setPosition(Math.cos(a) * r, Math.sin(a) * r, 1);
    if (long) m4.scale(new THREE.Vector3(2, 1.6, 1));
    ring.setMatrixAt(i, m4);
  }
  sun.add(ring);
  sun.position.set(...pal.sunDir).normalize().multiplyScalar(1300);
  sun.lookAt(0, 0, 0);
  sun.traverse((o) => {
    o.renderOrder = -9;
    o.frustumCulled = false;
  });
  sunMat.depthWrite = rayMat.depthWrite = false;
  follow.add(sun);

  // 切り絵の丘: 奥ほど淡い3枚の布
  for (let l = 0; l < 3; l++) {
    const R = [760, 900, 1060][2 - l]!;
    const N = 180;
    const pos: number[] = [];
    const uv: number[] = [];
    const idx: number[] = [];
    for (let i = 0; i <= N; i++) {
      const a = (i / N) * Math.PI * 2;
      const s = Math.sin(a);
      const c = Math.cos(a);
      const h =
        (60 + [0, 42, 88][2 - l]!) +
        noise2(s * 3.2 + 5, c * 3.2 + l * 9, seed + l) * (34 + 10 * (2 - l)) +
        noise2(s * 8 + 2, c * 8 + l * 4, seed + l + 5) * 14;
      pos.push(s * R, -60, c * R, s * R, h, c * R);
      uv.push((i / N) * R * Math.PI * 2, h + 60, (i / N) * R * Math.PI * 2, 0);
      if (i < N) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    const mat = new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      uniforms: {
        cA: { value: new THREE.Color(pal.hills[2 - l]!) },
        cH: { value: new THREE.Color(pal.horizon) },
        cS: { value: new THREE.Color(pal.stitch) },
        uFelt: { value: feltTexture() },
      },
      vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `
        varying vec2 vUv; uniform vec3 cA, cH, cS; uniform sampler2D uFelt;
        void main() {
          vec3 c = cA * (1.0 + (texture2D(uFelt, vUv * 0.011).r - 0.5) * 0.3);
          float e = vUv.y;
          c *= 1.0 + 0.08 * smoothstep(9.0, 0.0, e);
          float st = smoothstep(1.1, 0.5, abs(e - 9.0)) * step(0.42, fract(vUv.x / 15.0));
          c = mix(c, cS, st * 0.75);
          c = mix(c, cH, smoothstep(60.0, 200.0, e) * 0.6);
          gl_FragColor = vec4(c, 1.0);
          #include <colorspace_fragment>
        }`,
    });
    const hill = new THREE.Mesh(g, mat);
    hill.renderOrder = -8 + l;
    hill.frustumCulled = false;
    follow.add(hill);
  }

  // 綿の雲
  const puff = build(
    (
      [
        [0, 0, 0, 1.5],
        [1.7, -0.15, 0.1, 1.15],
        [-1.8, -0.2, -0.1, 1.2],
        [0.7, 0.75, -0.1, 1.05],
        [-0.8, 0.6, 0.2, 1.0],
        [2.9, -0.45, 0, 0.72],
        [-3.0, -0.5, 0.1, 0.75],
      ] as const
    ).map(([x, y, z, r], i) => ({
      // 大きい玉ほど細かく。遠くにあるので、これで十分なめらか
      g: lumpy(r > 1.1 ? 4 : 3, 0.16, 2.4, 30 + i),
      c: (_p: THREE.Vector3, n: THREE.Vector3) => new THREE.Color(1, 1, 1).multiplyScalar(0.86 + 0.16 * n.y),
      at: [x, y, z] as [number, number, number],
      scale: [r, r * 0.86, r] as [number, number, number],
    })),
  );
  const rng = makeRng(seed * 13 + 3);
  const count = 13;
  const cloudMat = feltMaterial({ vertexColors: true, color: pal.cloud, scale: 0.3, grain: 0.18, rim: 0.5, fuzz: 1 });
  const clouds = new THREE.InstancedMesh(puff, cloudMat, count);
  clouds.frustumCulled = false;
  const spots: { a: number; r: number; y: number; s: number; w: number }[] = [];
  for (let i = 0; i < count; i++)
    spots.push({ a: ((i + rng() * 0.7) / count) * Math.PI * 2, r: 270 + rng() * 300, y: 82 + rng() * 70, s: 9 + rng() * 11, w: rng() * 6 });
  const lines = new THREE.BufferGeometry();
  const linePos = new Float32Array(count * 6);
  lines.setAttribute('position', new THREE.BufferAttribute(linePos, 3));
  const strings = new THREE.LineSegments(lines, new THREE.LineBasicMaterial({ color: pal.stitch, transparent: true, opacity: 0.45, fog: false }));
  strings.frustumCulled = false;
  const sky2 = new THREE.Group();
  sky2.position.set(center.x, 0, center.z);
  sky2.add(clouds, strings);
  group.add(sky2);
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);

  return {
    group,
    update: (camera) => {
      follow.position.set(camera.x, 0, camera.z);
      const t = shared.time.value;
      for (let i = 0; i < count; i++) {
        const c = spots[i]!;
        const a = c.a + t * 0.0016;
        const x = Math.sin(a) * c.r + Math.sin(t * 0.3 + c.w) * 1.5;
        const z = Math.cos(a) * c.r;
        const y = c.y + Math.sin(t * 0.45 + c.w) * 1.4;
        q.setFromAxisAngle(up, a + Math.sin(c.w) * 0.5);
        m4.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(c.s, c.s, c.s));
        clouds.setMatrixAt(i, m4);
        linePos.set([x, y + c.s * 1.2, z, Math.sin(a) * c.r, 420, z], i * 6);
      }
      clouds.instanceMatrix.needsUpdate = true;
      lines.attributes.position!.needsUpdate = true;
    },
  };
}
