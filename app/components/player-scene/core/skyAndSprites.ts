/** 天空穹頂，以及用程式畫出來的小貼圖（標籤、影子、光暈） */
import { BackSide, CanvasTexture, Color, Float32BufferAttribute, Mesh, MeshBasicMaterial, SphereGeometry, SRGBColorSpace, Vector3 } from 'three'

/** 距離標籤：白底深色字的圓角膠囊 */
export function createLabelTexture(text: string): CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = 384
  canvas.height = 128
  const context = canvas.getContext('2d')!
  context.fillStyle = 'rgba(255,255,255,0.96)'
  context.beginPath()
  context.roundRect(8, 16, 368, 96, 48)
  context.fill()
  context.fillStyle = '#14305F'
  context.font = '600 64px system-ui, sans-serif'
  context.textAlign = 'center'
  context.textBaseline = 'middle'
  context.fillText(text, 192, 66)
  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  return texture
}

/** 假陰影用的貼圖：中心深、邊緣淡出的圓 */
export function createBlobTexture(): CanvasTexture {
  const size = 64
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const context = canvas.getContext('2d')!
  const gradient = context.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2)
  gradient.addColorStop(0, 'rgba(0,0,0,0.6)')
  gradient.addColorStop(0.55, 'rgba(0,0,0,0.45)')
  gradient.addColorStop(1, 'rgba(0,0,0,0)')
  context.fillStyle = gradient
  context.fillRect(0, 0, size, size)
  return new CanvasTexture(canvas)
}

/** 燈塔與球的光暈用的貼圖：中心白、往外淡出的圓 */
export function createGlowTexture(): CanvasTexture {
  const size = 128
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const context = canvas.getContext('2d')!
  const gradient = context.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2)
  gradient.addColorStop(0, 'rgba(255,250,235,1)')
  gradient.addColorStop(0.18, 'rgba(255,244,214,0.55)')
  gradient.addColorStop(0.5, 'rgba(255,236,190,0.12)')
  gradient.addColorStop(1, 'rgba(255,236,190,0)')
  context.fillStyle = gradient
  context.fillRect(0, 0, size, size)
  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  return texture
}

/** 薄雲：直接在天空球上用雜訊算，不用貼圖；越靠近地平線越淡 */
export function addClouds(material: MeshBasicMaterial): void {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSkyDir;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSkyDir = position;')
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vSkyDir;
float cloudHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float cloudNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(cloudHash(i), cloudHash(i + vec2(1.0, 0.0)), f.x), mix(cloudHash(i + vec2(0.0, 1.0)), cloudHash(i + vec2(1.0, 1.0)), f.x), f.y);
}
float cloudFbm(vec2 p) {
  float sum = 0.0;
  float gain = 0.5;
  for (int i = 0; i < 5; i++) {
    sum += gain * cloudNoise(p);
    p = mat2(1.6, 1.2, -1.2, 1.6) * p;
    gain *= 0.5;
  }
  return sum;
}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
vec3 skyDir = normalize(vSkyDir);
vec2 cloudUv = skyDir.xz / (max(skyDir.y, 0.0) + 0.22) * vec2(2.4, 4.4);
float cloud = smoothstep(0.52, 0.86, cloudFbm(cloudUv + 0.6 * cloudFbm(cloudUv * 0.7)));
cloud *= smoothstep(0.02, 0.2, skyDir.y) * 0.8;
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0, 0.99, 0.97), cloud);`)
  }
}

/** 地平線淺藍到天頂深藍的漸層天空：大球體加頂點色，一次 draw call，比 Sky addon 便宜 */
export function createSkyDome(horizonHex: number, zenithHex: number, glow?: { direction: Vector3, hex: number, strength: number }): Mesh {
  const geometry = new SphereGeometry(500, 32, 20)
  const horizon = new Color(horizonHex)
  const zenith = new Color(zenithHex)
  const glowColor = new Color(glow?.hex ?? 0)
  const position = geometry.getAttribute('position')
  const colors: number[] = []
  const mixed = new Color()
  const point = new Vector3()
  for (let i = 0; i < position.count; i++) {
    point.fromBufferAttribute(position, i).normalize()
    const t = Math.min(Math.max(point.y, 0), 1) ** 0.6
    mixed.copy(horizon).lerp(zenith, t)
    // 朝光源那一側的天空比較亮、比較暖，另一側維持原本的漸層
    if (glow)
      mixed.lerp(glowColor, Math.max(point.dot(glow.direction), 0) ** 3 * glow.strength)
    colors.push(mixed.r, mixed.g, mixed.b)
  }
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3))
  // 天空不受霧與色調映射影響，顏色才是設定的那組
  const sky = new Mesh(geometry, new MeshBasicMaterial({ vertexColors: true, side: BackSide, fog: false, toneMapped: false, depthWrite: false }))
  sky.renderOrder = -1
  return sky
}
