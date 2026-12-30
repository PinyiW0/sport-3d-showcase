/** 地面的燈光集中：投打之間最亮，往外慢慢變暗 */
import type { MeshStandardMaterial } from 'three'
import { extendShader } from './surfaceDetail'

export interface LightPool {
  /** 中心（three 座標的 x、z，公尺） */
  center: readonly [number, number]
  /** 從幾公尺開始變暗、到幾公尺最暗 */
  inner: number
  outer: number
}

/** strength：0 不變暗、1 最外圈全黑；外部改 value 就會生效 */
export function applyLightPool(material: MeshStandardMaterial, pool: LightPool, strength: { value: number }): void {
  extendShader(material, 'light-pool', (shader) => {
    shader.uniforms.uPoolStrength = strength
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vPoolXz;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvPoolXz = (modelMatrix * vec4(transformed, 1.0)).xz;')
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vPoolXz;\nuniform float uPoolStrength;')
      .replace('#include <opaque_fragment>', `outgoingLight *= 1.0 - uPoolStrength * smoothstep(${pool.inner.toFixed(1)}, ${pool.outer.toFixed(1)}, distance(vPoolXz, vec2(${pool.center[0].toFixed(1)}, ${pool.center[1].toFixed(1)})));\n#include <opaque_fragment>`)
  })
}
