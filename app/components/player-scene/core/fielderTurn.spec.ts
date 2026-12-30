import { describe, expect, it } from 'vitest'
import { fielderAngle } from './fielderTurn'

const spot = { x: -21, z: -25 }
const landing = { x: -15, z: -27 }
const facing = (angle: number) => ({ x: Math.sin(angle), z: Math.cos(angle) })

describe('守備員轉身看球', () => {
  it('擊球前面向本壘', () => {
    const f = facing(fielderAngle(spot, landing, -1, 0))
    expect(f.x / f.z).toBeCloseTo(21 / 25)
    expect(f.z).toBeGreaterThan(0)
  })

  it('擊球後面向落點', () => {
    const f = facing(fielderAngle(spot, landing, 3, 0))
    expect(f.x).toBeCloseTo(6 / Math.hypot(6, 2))
    expect(f.z).toBeCloseTo(-2 / Math.hypot(6, 2))
  })

  it('走比較短的那一邊，過程沒有瞬間跳動', () => {
    const angles = Array.from({ length: 200 }, (_, i) => fielderAngle(spot, { x: -30, z: -60 }, i / 100, 3))
    expect(Math.abs(angles.at(-1)! - angles[0]!)).toBeLessThanOrEqual(Math.PI)
    expect(Math.max(...angles.slice(1).map((a, i) => Math.abs(a - angles[i]!)))).toBeLessThan(0.1)
  })

  it('沒有落點時一直面向本壘', () => {
    expect(fielderAngle(spot, null, 3, 0)).toBe(fielderAngle(spot, null, -3, 0))
  })
})
