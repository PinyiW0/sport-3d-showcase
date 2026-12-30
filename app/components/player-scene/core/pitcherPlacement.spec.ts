import type { PoseFrameVec } from './types'
import { Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { MOUND, moundHeightAt, placePitcherFrames } from './pitcherPlacement'

function frame(timestampMs: number, left: Vector3, right: Vector3): PoseFrameVec {
  const points: Array<Vector3 | null> = Array.from<Vector3 | null>({ length: 17 }).fill(null)
  points[11] = new Vector3(-0.1, 1, left.z)
  points[12] = new Vector3(0.1, 1, left.z)
  points[15] = left
  points[16] = right
  return { timestampMs, points }
}

describe('moundHeightAt', () => {
  it('投手板前後的平台是平的，底圓之外為 0', () => {
    expect(moundHeightAt(0, MOUND.rubberZ)).toBeCloseTo(MOUND.height, 6)
    expect(moundHeightAt(MOUND.top.halfWidth, MOUND.top.backZ)).toBeCloseTo(MOUND.height, 6)
    expect(moundHeightAt(MOUND.baseRadius + 1, MOUND.centerZ)).toBe(0)
    expect(moundHeightAt(0, MOUND.centerZ + MOUND.baseRadius)).toBeCloseTo(0, 6)
  })

  it('往本壘方向每 1 呎降 1 吋', () => {
    const at = (feet: number) => moundHeightAt(0, MOUND.top.frontZ + feet * 0.3048)
    expect(at(1) - at(2)).toBeCloseTo(0.0254, 3)
    expect(at(5) - at(6)).toBeCloseTo(0.0254, 3)
  })
})

describe('placePitcherFrames', () => {
  const ankle = 0.08
  const frames = [
    frame(0, new Vector3(0.1, 0.05, -16.3), new Vector3(0.2, 0.05, -16.2)),
    frame(10, new Vector3(0.1, 0.05, -16.3), new Vector3(0.2, 0.05, -16.2)),
    frame(20, new Vector3(0.1, 0.05, -16.3), new Vector3(0.2, 0.3, -15.0)),
  ]

  it('軸心腳平移到投手板中心，只平移不旋轉', () => {
    const placed = placePitcherFrames(frames, 15, 20, ankle)
    const pivot = placed[0]!.points[15]!
    expect(pivot.x).toBeCloseTo(0, 6)
    expect(pivot.z).toBeCloseTo(MOUND.rubberZ, 6)
    // 兩腳相對位置（水平）不變
    const right = placed[0]!.points[16]!
    expect(right.x - pivot.x).toBeCloseTo(0.1, 6)
    expect(right.z - pivot.z).toBeCloseTo(0.1, 6)
  })

  it('腳踝抬到「丘面高 + 腳踝高度」，鞋底貼地不陷入', () => {
    const placed = placePitcherFrames(frames, 15, 20, ankle)
    expect(placed[0]!.points[15]!.y).toBeCloseTo(MOUND.height + ankle, 6)
    for (const f of placed) {
      for (const idx of [15, 16]) {
        const p = f.points[idx]!
        expect(p.y).toBeGreaterThanOrEqual(moundHeightAt(p.x, p.z) + ankle - 1e-9)
      }
    }
  })

  it('位移主方向反向時整段轉到朝 +Z', () => {
    const reversed = frames.map((f, i) => {
      const hip = f.points.map(p => p?.clone() ?? null)
      hip[11] = new Vector3(-0.1, 1, -16.3 - i)
      hip[12] = new Vector3(0.1, 1, -16.3 - i)
      return { timestampMs: f.timestampMs, points: hip }
    })
    const placed = placePitcherFrames(reversed, 15, 20, ankle)
    const first = placed[0]!.points[11]!.clone().add(placed[0]!.points[12]!).multiplyScalar(0.5)
    const last = placed[2]!.points[11]!.clone().add(placed[2]!.points[12]!).multiplyScalar(0.5)
    expect(last.z - first.z).toBeGreaterThan(1)
  })
})
