import { Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { gripWeight, pickLowerHand, solveTwoBone } from './gripIk'

describe('gripWeight', () => {
  it('近距離為 1、遠距離為 0、中間單調遞減', () => {
    expect(gripWeight(0.05)).toBe(1)
    expect(gripWeight(0.5)).toBe(0)
    expect(gripWeight(0.3)).toBeLessThan(gripWeight(0.2))
    expect(gripWeight(0.3)).toBeGreaterThan(0)
  })
})

describe('solveTwoBone', () => {
  it('手腕到得了時，肩肘、肘腕距離等於骨長，手肘朝 pole 側', () => {
    const shoulder = new Vector3(0, 0, 0)
    const target = new Vector3(0.4, 0, 0)
    const { elbow, wrist } = solveTwoBone(shoulder, target, new Vector3(0.2, -1, 0), 0.3, 0.3)
    expect(wrist.distanceTo(target)).toBeLessThan(1e-9)
    expect(elbow.distanceTo(shoulder)).toBeCloseTo(0.3, 6)
    expect(elbow.distanceTo(wrist)).toBeCloseTo(0.3, 6)
    expect(elbow.y).toBeLessThan(0)
  })

  it('超出可及範圍時手腕停在最遠處、不產生 NaN', () => {
    const { elbow, wrist } = solveTwoBone(new Vector3(), new Vector3(5, 0, 0), new Vector3(0, 1, 0), 0.3, 0.3)
    expect(wrist.length()).toBeLessThanOrEqual(0.6)
    expect(Number.isFinite(elbow.x + elbow.y + elbow.z)).toBe(true)
  })
})

describe('pickLowerHand', () => {
  it('多數幀中離握把尾端較近的那隻是下手', () => {
    const knob = [new Vector3(0, 0, 0), new Vector3(0, 0, 0)]
    const left = [new Vector3(0.05, 0, 0), new Vector3(0.05, 0, 0)]
    const right = [new Vector3(0.2, 0, 0), new Vector3(0.2, 0, 0)]
    expect(pickLowerHand(left, right, knob)).toBe('left')
    expect(pickLowerHand(right, left, knob)).toBe('right')
  })
})
