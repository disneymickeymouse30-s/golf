import * as THREE from 'three';
import { shared } from '../felt';

/**
 * ボア生地の毛足。同じ形を少しずつふくらませて何枚も重ね、
 * 外側ほど粒を小さく切り抜くことで、短い毛がびっしり生えて見える。
 */
export interface FurSpec {
  /** 毛の長さ (m) */
  len: number;
  /** 1m あたりの毛束の数 */
  density: number;
}

export const furQuality = { shells: 9 };

/** 毛足つきのメッシュを作る。頂点カラーが毛の色になる */
export function furMesh(geo: THREE.BufferGeometry, spec: FurSpec): THREE.Mesh {
  const g = new THREE.InstancedBufferGeometry();
  g.index = geo.index;
  for (const k of Object.keys(geo.attributes)) g.setAttribute(k, geo.attributes[k]!);
  const max = 16;
  g.setAttribute('aShell', new THREE.InstancedBufferAttribute(Float32Array.from({ length: max }, (_, i) => i), 1));
  const n = Math.max(1, furQuality.shells);
  g.instanceCount = n;
  const m = new THREE.MeshLambertMaterial({ vertexColors: true });
  m.onBeforeCompile = (s) => {
    s.uniforms.uLen = { value: spec.len };
    s.uniforms.uDen = { value: spec.density };
    s.uniforms.uN = { value: n };
    s.uniforms.uRim = shared.rim;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>
        attribute float aShell; uniform float uLen, uDen, uN; varying float vSh; varying vec3 vFur;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vSh = uN > 1.5 ? aShell / (uN - 1.0) : 0.0;
        vFur = mat3(0.36, 0.48, -0.8, -0.8, 0.6, 0.0, 0.48, 0.64, 0.6) * position * uDen;
        vFur += 0.9 * sin(vFur.yzx * 0.43 + 1.3);
        transformed += objectNormal * uLen * vSh - vec3(0.0, uLen * 0.45 * vSh * vSh, 0.0);`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        varying float vSh; varying vec3 vFur; uniform float uN; uniform vec3 uRim;
        float h31(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
        vec3 h33(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx) * p.zyx); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          vec3 id = floor(vFur); vec3 f = fract(vFur) - 0.5;
          float r = h31(id);
          float d = length(f - (h33(id) - 0.5) * 0.55);
          float far = smoothstep(0.9, 2.2, fwidth(vFur.x) + fwidth(vFur.y) + fwidth(vFur.z));
          if (vSh > 0.001) {
            float thick = 0.66 * (1.0 - vSh * (0.72 + 0.4 * r));
            if (d > mix(thick, 0.5 - vSh * 0.35, far)) discard;
          }
          float root = uN > 1.5 ? mix(0.66, 1.1, vSh) : 0.96;
          diffuseColor.rgb *= root * (0.94 + 0.12 * mix(r, 0.5, far));
        }`)
      .replace('#include <opaque_fragment>', `{
          float f = 1.0 - saturate(dot(normalize(vViewPosition), normal));
          outgoingLight += (diffuseColor.rgb * 0.75 + 0.05) * uRim * f * f * f * 0.6;
        }
        #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => 'fur';
  const mesh = new THREE.Mesh(g, m);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  // 影は1枚ぶんだけ描けば足りる
  mesh.onBeforeShadow = () => {
    g.instanceCount = 1;
  };
  mesh.onAfterShadow = () => {
    g.instanceCount = n;
  };
  return mesh;
}

/** つやのある部品（目・鼻） */
export function glossy(color: number): THREE.MeshPhongMaterial {
  return new THREE.MeshPhongMaterial({ color, specular: 0xffffff, shininess: 120 });
}
