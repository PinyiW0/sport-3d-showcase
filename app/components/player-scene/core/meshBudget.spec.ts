import type { BudgetAdvice } from './meshBudget'
import { describe, expect, it } from 'vitest'
import { FrameBudget } from './meshBudget'

function feed(budget: FrameBudget, deltaMs: number, count: number, atLowest = false) {
  const advice: BudgetAdvice[] = []
  for (let i = 0; i < count; i++)
    advice.push(budget.push(deltaMs, atLowest))
  return advice.filter(a => a !== 'keep')
}

describe('依幀時間降畫質', () => {
  it('順暢時不降，持續太慢才降', () => {
    expect(feed(new FrameBudget(), 16, 200)).toEqual([])
    expect(feed(new FrameBudget(), 33, 45)).toEqual(['lower'])
  })

  it('單次長卡頓（切分頁）不算', () => {
    const budget = new FrameBudget()
    expect(feed(budget, 2000, 100)).toEqual([])
    expect(feed(budget, 16, 45)).toEqual([])
  })

  it('更新率被鎖在 30 fps：降到底也沒變快就還原，之後不再降', () => {
    const budget = new FrameBudget()
    expect(feed(budget, 33.3, 45)).toEqual(['lower'])
    expect(feed(budget, 33.3, 45, true)).toEqual(['restore'])
    expect(feed(budget, 33.3, 200)).toEqual([])
  })

  it('降畫質有效時留在低畫質', () => {
    const budget = new FrameBudget()
    feed(budget, 50, 45)
    expect(feed(budget, 25, 200, true)).toEqual([])
  })
})
