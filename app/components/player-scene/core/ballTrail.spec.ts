import type { Mesh, ShaderMaterial } from 'three'
import { GreaterDepth, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { createBallTrail, updateBallTrail } from './ballTrail'
import { accelerationPath } from './pitchPath'

const path = accelerationPath(new Vector3(0, 2, -18), new Vector3(0, 1, 0), 0.5, new Vector3(0, -4, 0))
const style = { color: 0x3D8BFF, hot: 0xFFFFFF, tailSec: 0.1, lineOpacity: 0.4 }

describe('球的彗尾', () => {
  it('每一段記的時間，就是球經過那個位置的時間', () => {
    const { position, time } = createBallTrail(path, style).geometry.attributes
    for (const i of [0, 100, 240]) {
      const point = new Vector3().fromBufferAttribute(position!, i)
      expect(point.distanceTo(path.at(time!.getX(i)))).toBeLessThan(1e-4)
    }
  })

  it('球還沒出發、或整條淡完時不顯示', () => {
    const trail = createBallTrail(path, style)
    updateBallTrail(trail, -0.1)
    expect(trail.visible).toBe(false)
    updateBallTrail(trail, 0.2)
    expect(trail.visible).toBe(true)
    updateBallTrail(trail, 0.9, 0)
    expect(trail.visible).toBe(false)
  })

  it('被擋住的那段另外畫淡的，而且跟著同一個時間走', () => {
    const trail = createBallTrail(path, style)
    const behind = (trail.children[0] as Mesh).material as ShaderMaterial
    updateBallTrail(trail, 0.2)
    expect(behind.depthFunc).toBe(GreaterDepth)
    expect(behind.uniforms.uHead!.value).toBe(0.2)
    expect(behind.uniforms.uDim!.value).toBeLessThan(0.5)
    expect(trail.material.uniforms.uDim!.value).toBe(1)
  })
})
