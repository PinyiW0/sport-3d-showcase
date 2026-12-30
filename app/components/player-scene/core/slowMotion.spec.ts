import { describe, expect, it } from 'vitest'
import { SLOW_RATE, slowMotionRate } from './slowMotion'

describe('擊球自動慢動作', () => {
  it('擊球當下最慢，離擊球夠遠時維持原速', () => {
    expect(slowMotionRate(1, 3, 3)).toBeCloseTo(SLOW_RATE)
    expect(slowMotionRate(1, 2, 3)).toBeCloseTo(1)
    expect(slowMotionRate(1, 4, 3)).toBeCloseTo(1)
  })

  it('進入慢動作時逐漸變慢，不會突然切換', () => {
    const rates = [2.68, 2.72, 2.76, 2.8].map(t => slowMotionRate(1, t, 3))
    expect(rates).toEqual([...rates].sort((a, b) => b - a))
    expect(rates[1]).toBeGreaterThan(SLOW_RATE)
    expect(rates[1]).toBeLessThan(1)
  })

  it('原本就更慢時不改變', () => {
    expect(slowMotionRate(0.05, 3, 3)).toBe(0.05)
  })
})
