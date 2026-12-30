import type { PoseFrameVec } from './types'
import { Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { heightPivot, heightRangeCm, medianHeightM, scaleFrames } from './batterHeight'

/** 直立的人：k 是身形比例 */
function person(k: number): PoseFrameVec {
  const points = Array.from<Vector3 | null>({ length: 17 }).fill(null)
  points[0] = new Vector3(1, 1.6 * k, 0)
  for (const [shoulder, hip, knee, ankle, z] of [[5, 11, 13, 15, -0.15], [6, 12, 14, 16, 0.15]] as const) {
    points[shoulder] = new Vector3(1, 1.4 * k, z)
    points[hip] = new Vector3(1, 0.9 * k, z)
    points[knee] = new Vector3(1, 0.5 * k, z)
    points[ankle] = new Vector3(1, 0.1 * k, z)
  }
  return { timestampMs: 0, points }
}

describe('打者身高', () => {
  it('少棒選手的資料可以輸入少棒的身高，成人資料則不行', () => {
    const [youthMin, youthMax] = heightRangeCm(137)
    expect(youthMin).toBeLessThan(135)
    expect(youthMax).toBeGreaterThan(150)
    expect(heightRangeCm(184)[0]).toBeGreaterThan(135)
  })

  it('少數幾格骨架估得離譜時，身高不受影響', () => {
    expect(medianHeightM([person(1), person(1), person(3)])).toBeCloseTo(medianHeightM([person(1)]))
  })

  it('縮放後腳踩的地面與站的位置不變，身體等比變高', () => {
    const frame = person(1)
    const [scaled] = scaleFrames([frame], 1.1, heightPivot(frame))
    expect(scaled!.points[11]!.y).toBeCloseTo(0.99)
    expect(scaled!.points[11]!.x).toBeCloseTo(1)
    expect(new Vector3(1, 0, 0).distanceTo(heightPivot(scaled!))).toBeCloseTo(0)
  })

  it('缺測的關節維持缺測，原始資料不被改動', () => {
    const frame = person(1)
    const [scaled] = scaleFrames([frame], 0.9, heightPivot(frame))
    expect(scaled!.points[9]).toBeNull()
    expect(frame.points[0]!.y).toBeCloseTo(1.6)
  })
})
