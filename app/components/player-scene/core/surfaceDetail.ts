/**
 * 表面材質：用程式算出草、泥土、皮革、皮膚、木紋的深淺與凹凸，不需要貼圖。
 * 每一層細紋在小到畫不出來時會自動淡掉，遠看才不會閃。
 */
import type { Material, WebGLProgramParametersWithUniforms } from 'three'

type ShaderPatch = (shader: WebGLProgramParametersWithUniforms) => void

/** 在材質的著色器上疊加一段修改；可以疊好幾次，不會互相蓋掉 */
export function extendShader(material: Material, key: string, patch: ShaderPatch): void {
  const previousPatch = material.onBeforeCompile
  const previousKey = material.customProgramCacheKey()
  material.onBeforeCompile = (shader, renderer) => {
    previousPatch.call(material, shader, renderer)
    patch(shader)
  }
  material.customProgramCacheKey = () => `${previousKey}|${key}`
  material.needsUpdate = true
}

const NOISE = /* glsl */`
float dHash(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.x + p.y) * p.z);
}
float dNoise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(dHash(i), dHash(i + vec3(1, 0, 0)), f.x), mix(dHash(i + vec3(0, 1, 0)), dHash(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(dHash(i + vec3(0, 0, 1)), dHash(i + vec3(1, 0, 1)), f.x), mix(dHash(i + vec3(0, 1, 1)), dHash(i + vec3(1, 1, 1)), f.x), f.y),
    f.z);
}
/* 一層雜訊，-0.5..0.5；一格小於約兩個像素時淡出。
   低角度看地面時，一個像素在遠近方向涵蓋很長、左右方向很短：只看長的那邊會太早淡掉，地面就糊成一片 */
float dLayer(vec3 p, vec3 freq) {
  vec3 q = p * freq;
  float a = length(dFdx(q));
  float b = length(dFdy(q));
  float fade = 1.0 - smoothstep(0.35, 0.9, max(min(a, b), 0.4 * max(a, b)));
  return fade > 0.0 ? (dNoise(q) - 0.5) * fade : 0.0;
}
vec3 dBump(vec3 surf, vec3 n, float h, float face) {
  vec3 sx = dFdx(surf);
  vec3 sy = dFdy(surf);
  vec3 r1 = cross(sy, n);
  vec3 r2 = cross(n, sx);
  float det = dot(sx, r1) * face;
  /* 面幾乎側對鏡頭時除不出方向，維持原法線，不然會冒出白點 */
  if (abs(det) < 1e-10 || h == 0.0)
    return n;
  vec3 grad = sign(det) * (dFdx(h) * r1 + dFdy(h) * r2);
  return normalize(abs(det) * n - grad);
}`

/** 各種表面：可改 diffuseColor、dHeight（公尺）、dRough（粗糙度增減）；p 是位置（公尺） */
const SURFACES = {
  grass: /* glsl */`
    float tuft = dLayer(p, vec3(16.0, 1.0, 16.0));
    float blade = dLayer(p, vec3(95.0, 1.0, 60.0));
    float fine = dLayer(p, vec3(210.0, 1.0, 150.0));
    float patchy = dNoise(p * vec3(0.45, 1.0, 0.45)) - 0.5;
    diffuseColor.rgb *= 1.0 + 0.2 * tuft + 0.75 * blade + 0.5 * fine + 0.1 * patchy;
    diffuseColor.r *= 1.0 + 0.22 * patchy + 0.25 * blade;
    dHeight = 0.010 * blade + 0.008 * tuft;`,
  dirt: /* glsl */`
    float clump = dLayer(p, vec3(9.0, 1.0, 9.0));
    float grain = dLayer(p, vec3(75.0, 1.0, 75.0));
    float sand = dLayer(p, vec3(230.0, 1.0, 230.0));
    float pebble = smoothstep(0.32, 0.42, dLayer(p + 7.0, vec3(38.0, 1.0, 38.0)));
    diffuseColor.rgb *= 1.0 + 0.11 * clump + 0.34 * grain + 0.36 * sand;
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 1.45, pebble * 0.6);
    dHeight = 0.012 * clump + 0.0045 * grain + 0.0015 * sand + 0.003 * pebble;`,
  chalk: /* glsl */`
    float worn = dNoise(p * vec3(5.0, 1.0, 5.0)) + 0.9 * dLayer(p, vec3(48.0, 1.0, 48.0)) + 0.6 * dLayer(p, vec3(150.0, 1.0, 150.0));
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.36, 0.22, 0.14), 0.62 * smoothstep(0.62, 1.05, worn));
    dHeight = 0.002 * worn;`,
  wall: /* glsl */`
    float stain = dNoise(p * vec3(0.9, 0.35, 0.9)) - 0.5;
    diffuseColor.rgb *= 1.0 + 0.28 * stain + 0.12 * dLayer(p, vec3(14.0));`,
  wood: /* glsl */`
    float ring = dNoise(p * vec3(75.0, 3.0, 75.0));
    float pore = dLayer(p, vec3(420.0, 14.0, 420.0));
    diffuseColor.rgb *= mix(vec3(0.72, 0.62, 0.5), vec3(1.08), smoothstep(0.25, 0.7, ring)) * (1.0 + 0.3 * pore);
    dRough = 0.12 * (0.5 - ring);`,
  /** 球衣球褲：細織紋，邊緣像絨毛一樣微微發亮 */
  cloth: /* glsl */`
    float knit = dLayer(p, vec3(380.0, 520.0, 380.0));
    float soft = dNoise(p * 9.0) - 0.5;
    diffuseColor.rgb *= 1.0 + 0.14 * knit + 0.08 * soft;
    dHeight = 0.0005 * knit;`,
  /** 球員身上沒有貼圖的零件：每個頂點記著皮膚、皮革各佔幾成與粗糙度 */
  body: /* glsl */`
    float skin = vDetail.x;
    float leather = vDetail.y;
    float blush = dNoise(p * 26.0) - 0.5;
    float pores = dLayer(p, vec3(520.0));
    vec3 skinTone = diffuseColor.rgb * vec3(1.0, 0.84, 0.72) * (1.0 + vec3(0.10, 0.20, 0.24) * blush) * (1.0 + 0.05 * pores);
    float wear = dNoise(p * 34.0) - 0.5;
    float crease = 1.0 - abs(2.0 * dNoise(p * vec3(85.0)) - 1.0);
    float grainL = dLayer(p, vec3(330.0));
    vec3 hide = diffuseColor.rgb * (1.0 + 0.45 * wear) * (1.0 - 0.3 * smoothstep(0.82, 1.0, crease)) * (1.0 + 0.2 * grainL);
    diffuseColor.rgb = mix(mix(diffuseColor.rgb, skinTone, skin), hide, leather);
    dHeight = skin * 0.00012 * pores + leather * (0.0009 * grainL - 0.0012 * smoothstep(0.75, 1.0, crease));
    dRough = vDetail.z - roughness + leather * 0.22 * wear + skin * 0.08 * blush;`,
} as const
export type Surface = keyof typeof SURFACES

/** 每個零件的 [皮膚, 皮革] 成分；沒列到的是單純塑膠或橡膠 */
const PART_DETAIL: Record<string, readonly [number, number]> = {
  M_Skin: [1, 0],
  M_Mitt: [0, 1],
  M_MittWeb: [0, 1],
  M_Belt: [0, 0.3],
  M_Shoe: [0, 0.25],
}

/** M_Glove 是手：打者戴打擊手套（皮革），其他人是光著的手（皮膚） */
export function partDetail(materialName: string, bareHands: boolean): readonly [number, number] {
  if (materialName === 'M_Glove')
    return bareHands ? [1, 0] : [0, 0.35]
  return PART_DETAIL[materialName] ?? [0, 0]
}

/** 位置取模型擺姿勢之前的座標，紋路才會黏在身上，不會隨動作滑動 */
export function applySurface(material: Material, surface: Surface): void {
  const perVertex = surface === 'body'
  extendShader(material, `surface-${surface}`, (shader) => {
    const varying = `varying vec3 vDetailPos;${perVertex ? '\nvarying vec3 vDetail;' : ''}`
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${varying}${perVertex ? '\nattribute vec3 detail;' : ''}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvDetailPos = position;${perVertex ? '\nvDetail = detail;' : ''}`)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${varying}\n${NOISE}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\nfloat dHeight = 0.0;\nfloat dRough = 0.0;\n{\nvec3 p = vDetailPos;${SURFACES[surface]}\n}`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = clamp(roughnessFactor + dRough, 0.05, 1.0);')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = dBump(-vViewPosition, normal, dHeight, faceDirection);')
    if (surface === 'cloth') {
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <opaque_fragment>', 'outgoingLight *= 1.0 + 0.55 * pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 3.0);\n#include <opaque_fragment>')
    }
  })
}

/** 頂點顏色夾在 0..1：很薄的面在邊緣取樣時會算到面的外側，顏色超過 1 就冒出白點。會換掉 color_fragment，要最後才套 */
export function clampVertexColors(material: Material): void {
  extendShader(material, 'clamp-color', (shader) => {
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <color_fragment>', '#ifdef USE_COLOR\ndiffuseColor.rgb *= clamp(vColor.rgb, 0.0, 1.0);\n#endif')
  })
}

/**
 * 遠處大樓：樓層與窗格直接算在牆面上，不用貼圖。白天是略深的玻璃，夜間少數幾扇透出微光。
 * 回傳夜間程度（0 白天、1 夜間），切換燈光時改它的 value。
 */
export function applyWindows(material: Material): { value: number } {
  const night = { value: 0 }
  extendShader(material, 'windows', (shader) => {
    shader.uniforms.uNight = night
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWallPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWallPos = position;')
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vWallPos;
uniform float uNight;
float windowHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
vec3 wallNormal = normalize(cross(dFdx(vWallPos), dFdy(vWallPos)));
/* 沿著牆面的水平位置；正反面取同一個方向 */
vec2 along = normalize(vec2(-wallNormal.z, wallNormal.x) + 1e-5);
along *= along.x < 0.0 ? -1.0 : 1.0;
vec2 cell = vec2(dot(vWallPos.xz, along) / 2.4, vWallPos.y / 3.4);
vec2 inCell = abs(fract(cell) - 0.5);
vec2 soft = max(fwidth(cell), 1e-4);
vec2 pane = 1.0 - smoothstep(vec2(0.36, 0.27) - soft, vec2(0.36, 0.27) + soft, inCell);
float glassArea = pane.x * pane.y * (1.0 - step(0.5, abs(wallNormal.y)));
vec2 windowId = floor(cell);
float windowRandom = windowHash(windowId);
diffuseColor.rgb *= mix(1.0, 0.62 + 0.16 * windowRandom, glassArea);
float litWindow = glassArea * step(0.86, windowRandom) * (0.4 + 0.6 * windowHash(windowId + 9.0));`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(0.13, 0.115, 0.09) * litWindow * uNight;')
  })
  return night
}
