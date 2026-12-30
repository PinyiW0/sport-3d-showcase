import type { RollSample } from './gripRoll'
import { Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { smoothRoll } from './gripRoll'

const axis = new Vector3(0, 1, 0)
const sample = (x: number, z: number, weight = 1): RollSample => ({ axis, toward: new Vector3(x, 1, z).normalize(), weight })

describe('繞著軸往哪邊的方向', () => {
  it('方向掃過和軸平行的位置時，不會一瞬間翻過去', () => {
    // 從軸的一側掃到另一側，中間幾乎平行
    const samples = Array.from({ length: 101 }, (_, i) => sample((i - 50) / 50, 0.01))
    const rolls = smoothRoll(samples, 10)
    const steps = rolls.slice(1).map((r, i) => r.angleTo(rolls[i]!) * 180 / Math.PI)
    expect(Math.max(...steps)).toBeLessThan(15)
    expect(rolls[0]!.x).toBeLessThan(-0.9)
    expect(rolls.at(-1)!.x).toBeGreaterThan(0.9)
  })

  it('方向一直不變時，結果就是那一側，而且垂直於軸', () => {
    const rolls = smoothRoll(Array.from<RollSample>({ length: 20 }).fill(sample(1, 0)), 5)
    for (const roll of rolls) {
      expect(roll.x).toBeCloseTo(1)
      expect(roll.dot(axis)).toBeCloseTo(0)
    }
  })

  it('權重歸零之後維持最後的角度', () => {
    const rolls = smoothRoll([...Array.from<RollSample>({ length: 10 }).fill(sample(1, 0)), ...Array.from<RollSample>({ length: 60 }).fill(sample(0, 1, 0))], 5)
    expect(rolls.at(-1)!.x).toBeCloseTo(1)
  })
})
