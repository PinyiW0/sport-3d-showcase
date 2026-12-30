import { Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { createSeatGeometry, parseSeats } from './seats'

describe('看台的立體椅子', () => {
  it('照分組讀出位置，並面向檔案記的方向', () => {
    // 本壘後方 20 公尺、高 1.5 公尺，面向投手（球場座標 +y，角度 90 度）
    const groups = parseSeats(new Int16Array([0, -2000, 150, 15708, 3, 500, -2000, 150, 15708, 3, 0, -3000, 600, 15708, 104]).buffer)
    expect(groups.map(g => g.length)).toEqual([2, 1])
    const seat = groups[0]![0]!
    const at = new Vector3().setFromMatrixPosition(seat)
    expect(at.toArray().map(v => +v.toFixed(3))).toEqual([0, 1.5, 20])
    const facing = new Vector3(0, 0, 1).transformDirection(seat)
    expect(facing.z).toBeCloseTo(-1, 3)
  })

  it('椅子比 55 公分的座位間隔窄，坐面高度正常', () => {
    const geometry = createSeatGeometry()
    geometry.computeBoundingBox()
    const { min, max } = geometry.boundingBox!
    expect(max.x - min.x).toBeLessThan(0.55)
    expect(max.y).toBeCloseTo(0.83, 2)
    expect(min.y).toBe(0)
  })
})
