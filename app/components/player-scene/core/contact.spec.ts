import { Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { medianBatLength, nearestContactFrame } from './contact'

const bat = (heads: number[]) => heads.map((x, i) => ({ timestampMs: i * 8, points: [new Vector3(0, 0, 0), new Vector3(x, 0, 0)] }))

describe('擊球瞬間', () => {
  const ball = [2, 1, 0.1, 0.5].map(y => new Vector3(0.5, y, 0))

  it('取球棒離球最近的一格', () => {
    expect(nearestContactFrame(bat([0.8, 0.8, 0.8, 0.8]), ball, 1)).toBe(2)
  })

  it('擊球那一格沒量到球時，用資料給的擊球點仍找得到球棒碰球的那一格', () => {
    const swing = [2, 1, 0.1, 0.9].map((y, i) => ({ timestampMs: i * 8, points: [new Vector3(0, y, 0), new Vector3(0.8, y, 0)] }))
    const point = new Vector3(0.5, 0, 0)
    expect(nearestContactFrame(swing, swing.map(() => point), 1)).toBe(2)
  })

  it('只在前後幾格內找，附近沒有球時維持原本那一格', () => {
    expect(nearestContactFrame(bat([0.8, 0.8, 0.8, 0.8]), ball, 0, 1)).toBe(1)
    expect(nearestContactFrame(bat([0.8, 0.8]), [null, null], 1)).toBe(1)
  })
})

describe('球棒長度', () => {
  it('取中位數，不受少數跳動影響', () => {
    expect(medianBatLength(bat([0.8, 0.82, 0.5, 0.81, 0.95]))).toBeCloseTo(0.81)
  })

  it('沒有量測時回傳 null', () => {
    expect(medianBatLength([{ timestampMs: 0, points: [null, null] }])).toBeNull()
  })
})
