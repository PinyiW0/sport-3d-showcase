import type { PoseFrameVec } from './types'
import { Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { buildFootTrack, heelPitch, sampleToeYaw, toeYaw } from './footPlant'

const flat = () => 0

/** 面向 +X 站立的人（左髖在 -Z 側）；kneeOut 是膝蓋往前凸的距離 */
function standing(kneeOut: Vector3, ankleY = 0.1): Array<Vector3 | null> {
  const points: Array<Vector3 | null> = Array.from<Vector3 | null>({ length: 17 }).fill(null)
  for (const [hip, knee, ankle, z] of [[11, 13, 15, -0.12], [12, 14, 16, 0.12]] as const) {
    points[hip] = new Vector3(0, 0.9, z)
    points[knee] = new Vector3(0, 0.5, z).add(kneeOut)
    points[ankle] = new Vector3(0, ankleY, z)
  }
  return points
}

describe('腳尖方向', () => {
  it('腿伸直時朝骨盆正面', () => {
    expect(toeYaw(standing(new Vector3()), 0)).toBeCloseTo(Math.PI / 2)
    expect(toeYaw(standing(new Vector3()), 1)).toBeCloseTo(Math.PI / 2)
  })

  it('膝蓋往外彎時跟著膝蓋轉，但不會轉到身體後面', () => {
    const outward = toeYaw(standing(new Vector3(0.1, 0, -0.1)), 0)!
    expect(outward).toBeGreaterThan(Math.PI / 2 + 0.2)
    const backward = toeYaw(standing(new Vector3(-0.4, 0, 0.01)), 0)!
    expect(Math.cos(backward - Math.PI / 2)).toBeGreaterThan(0)
  })

  it('缺關節點時回傳 null', () => {
    const points = standing(new Vector3())
    points[13] = null
    expect(toeYaw(points, 0)).toBeNull()
  })
})

describe('整段的腳部資料', () => {
  it('踩地高度取低百分位，抬腳的幀不影響', () => {
    const frames: PoseFrameVec[] = Array.from({ length: 10 }, (_, i) => ({
      timestampMs: i * 8,
      points: standing(new Vector3(0.1, 0, 0), i < 6 ? 0.1 : 0.5),
    }))
    const track = buildFootTrack(frames, flat)
    expect(track.plantedHeight[0]).toBeCloseTo(0.1)
    expect(track.plantedHeight[1]).toBeCloseTo(0.1)
  })

  it('角度跨過 ±180° 時不會突然轉一圈，範圍外取首尾', () => {
    const track = { timesMs: [0, 10], yaw: [[3.1, 3.2], [0, 0]] as [number[], number[]], plantedHeight: [0, 0] as [number, number] }
    expect(sampleToeYaw(track, 0, 5)).toBeCloseTo(3.15)
    expect(sampleToeYaw(track, 0, -100)).toBeCloseTo(3.1)
    expect(sampleToeYaw(track, 0, 999)).toBeCloseTo(3.2)
  })
})

describe('腳跟抬高的角度', () => {
  it('踩平時為 0，抬越高角度越大，超過腳掌長度時停在最大值', () => {
    expect(heelPitch(0, 0.14, 0.07)).toBeCloseTo(0)
    expect(heelPitch(-0.05, 0.14, 0.07)).toBeCloseTo(0)
    expect(heelPitch(0.05, 0.14, 0.07)).toBeGreaterThan(heelPitch(0.02, 0.14, 0.07))
    expect(heelPitch(5, 0.14, 0.07)).toBeCloseTo(Math.PI / 2 - Math.asin(0.07 / Math.hypot(0.14, 0.07)))
  })
})
