import * as THREE from 'three';
import { feltTexture } from './textures';

/** 全マテリアルで共有する値（毎フレーム view が更新する） */
export const shared = {
  time: { value: 0 },
  /** カメラとボールの間にある木を透かすための注目点 */
  focus: { value: new THREE.Vector3(0, -999, 0) },
  seeThrough: { value: 0 },
  rim: { value: new THREE.Color(0xffffff) },
  wind: { value: new THREE.Vector2() },
};

export interface FeltOptions {
  color?: number;
  vertexColors?: boolean;
  /** 繊維の細かさ（1mあたりの繰り返し） */
  scale?: number;
  /** 繊維の濃淡の強さ */
  grain?: number;
  /** 輪郭のふわっとした明るさ */
  rim?: number;
  side?: THREE.Side;
  /** カメラをさえぎるとき網点で透かす */
  seeThrough?: boolean;
  /** 風でゆれる（木の上の方ほど大きく） */
  sway?: number;
  map?: THREE.Texture;
  transparent?: boolean;
  /** 頂点の aTint が 1 の所だけ、個体ごとの色を受ける */
  tintAttr?: boolean;
  /** 毛糸を巻いた筋をつける */
  yarn?: boolean;
  /** 輪郭を毛羽立たせる。値は毛の粗さ（1m あたり） */
  fuzz?: number;
}

/**
 * フェルト生地のマテリアル。Lambert に「繊維のムラ」と「輪郭の毛羽」を足したもの。
 * UV 不要（物体座標の三方向から貼る）。
 */
export function feltMaterial(o: FeltOptions = {}): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({
    color: o.color ?? 0xffffff,
    vertexColors: o.vertexColors ?? false,
    side: o.side ?? THREE.FrontSide,
    map: o.map ?? null,
    transparent: o.transparent ?? false,
  });
  // 数値は uniform で渡す。こうすると、生地の種類が違っても同じシェーダーを使いまわせる
  const uFib = { value: new THREE.Vector4(o.scale ?? 1, o.grain ?? 0.5, o.rim ?? 0.35, o.fuzz ?? 0) };
  const uSway = { value: o.sway ?? 0 };
  m.onBeforeCompile = (s) => {
    s.uniforms.uFib = uFib;
    s.uniforms.uSway = uSway;
    s.uniforms.uFelt = { value: feltTexture() };
    s.uniforms.uTime = shared.time;
    s.uniforms.uFocus = shared.focus;
    s.uniforms.uSee = shared.seeThrough;
    s.uniforms.uRim = shared.rim;
    s.uniforms.uWind = shared.wind;
    s.vertexShader = s.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vObj; varying vec3 vObjN; varying vec3 vWorld;
        uniform float uTime, uSway; uniform vec2 uWind;
        ${o.tintAttr ? 'attribute float aTint;' : ''}
        ${o.yarn ? 'varying vec3 vRaw;' : ''}`,
      )
      .replace(
        '#include <color_vertex>',
        o.tintAttr
          ? `vColor = vec4(color, 1.0);
        #ifdef USE_INSTANCING_COLOR
          vColor.rgb *= mix(vec3(1.0), instanceColor.rgb, aTint);
        #endif`
          : '#include <color_vertex>',
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vObj = position; vObjN = normal;
        ${o.yarn ? 'vRaw = position;' : ''}
        #ifdef USE_INSTANCING
          vObj += instanceMatrix[3].xyz * 0.37;
        #endif`,
      )
      .replace(
        '#include <project_vertex>',
        `${
          o.sway
            ? `{
          float k = max(position.y, 0.0); 
          vec3 ip = vec3(0.0);
          #ifdef USE_INSTANCING
            ip = instanceMatrix[3].xyz;
          #endif
          float w = (sin(uTime * 1.3 + ip.x * 0.31 + ip.z * 0.23) + 0.5 * sin(uTime * 2.7 + ip.x)) * uSway;
          transformed.xz += (uWind * 0.012 + vec2(w, w * 0.6) * (0.35 + 0.1 * length(uWind))) * k * k * 0.006;
        }`
            : ''
        }
        #include <project_vertex>
        {
          vec4 wp = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
            wp = instanceMatrix * wp;
          #endif
          vWorld = (modelMatrix * wp).xyz;
        }`,
      );
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vObj; varying vec3 vObjN; varying vec3 vWorld;
        ${o.yarn ? 'varying vec3 vRaw;' : ''}
        uniform sampler2D uFelt; uniform vec3 uFocus; uniform float uSee; uniform vec3 uRim; uniform vec4 uFib;
        vec4 feltTri(vec3 p, vec3 n) {
          vec3 b = pow(abs(n), vec3(4.0)); b /= (b.x + b.y + b.z + 1e-4);
          return texture2D(uFelt, p.zy) * b.x + texture2D(uFelt, p.xz) * b.y + texture2D(uFelt, p.xy) * b.z;
        }`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        ${
          o.seeThrough
            ? `if (uSee > 0.01) {
          vec3 ab = uFocus - cameraPosition; vec3 ap = vWorld - cameraPosition;
          float t = clamp(dot(ap, ab) / max(dot(ab, ab), 1e-4), 0.0, 1.0);
          float dl = length(ap - ab * t);
          float nearCam = length(ap);
          float hide = uSee * max(smoothstep(2.6, 1.0, dl) * step(t, 0.97), smoothstep(5.0, 2.5, nearCam));
          vec2 q = mod(floor(gl_FragCoord.xy), 4.0);
          float th = mod(q.x * 5.0 + q.y * 7.0 + q.x * q.y * 3.0, 16.0) / 16.0;
          if (hide > th + 0.02) discard;
        }`
            : ''
        }
        ${
          o.fuzz
            ? `{
          float ndv = abs(dot(normalize(vViewPosition), normalize(vNormal)));
          float hair = smoothstep(0.4, 0.6, feltTri(vObj * uFib.w, vObjN).r);
          if (ndv < 0.42 * hair * smoothstep(0.5, 0.2, fwidth(vObj.x + vObj.y) * uFib.w * 8.0)) discard;
        }`
            : ''
        }
        vec4 fl = feltTri(vObj * uFib.x, vObjN);
        vec4 fl2 = feltTri(vObj * uFib.x * 0.21 + 0.3, vObjN);
        diffuseColor.rgb *= 1.0 + (fl.r - 0.5) * uFib.y * 1.7 + (fl2.g - 0.5) * uFib.y * 0.45;
        ${
          o.yarn
            ? `{
          vec3 yn = normalize(vRaw - vec3(0.0, 1.25, 0.0));
          float d1 = dot(yn, vec3(0.8, 0.4, 0.44)), d2 = dot(yn, vec3(-0.5, 0.75, 0.43)), d3 = dot(yn, vec3(0.1, -0.35, 0.93)), d4 = dot(yn, vec3(0.45, 0.1, -0.88));
          float m = max(max(abs(d1), abs(d2)), max(abs(d3), abs(d4)));
          float q = m == abs(d1) ? dot(yn, vec3(-0.45, 0.89, 0.0)) : m == abs(d2) ? dot(yn, vec3(0.83, 0.55, 0.0)) : m == abs(d3) ? dot(yn, vec3(0.96, 0.27, 0.0)) : dot(yn, vec3(0.1, 0.96, 0.2));
          float fw = fwidth(q * 9.0);
          diffuseColor.rgb *= mix(1.0, 0.72 + 0.36 * abs(sin(q * 28.0)), smoothstep(0.8, 0.2, fw));
        }`
            : ''
        }`,
      )
      .replace(
        '#include <opaque_fragment>',
        `{
          float f = 1.0 - saturate(dot(normalize(vViewPosition), normal));
          outgoingLight += diffuseColor.rgb * uRim * uFib.z * f * f * f * 1.6 + uRim * uFib.z * 0.05 * f * f;
        }
        #include <opaque_fragment>`,
      );
  };
  m.customProgramCacheKey = () =>
    `felt-${[o.seeThrough, o.sway, o.map, o.tintAttr, o.yarn, o.fuzz].map((v) => (v ? 1 : 0)).join('')}`;
  return m;
}
