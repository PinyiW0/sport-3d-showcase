import { Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { fitIncomingBall } from './incomingBall'
import { incomingMetrics, pitcherMetrics } from './pitchMetrics'

const FRAME_SEC = 0.008
const CONTACT = 20
const at = (t: number) => new Vector3(-0.2 - 1.5 * t, 0.6 - 4 * t - 4.905 * t * t, -1.2 + 14 * t)
const ball = Array.from({ length: 30 }, (_, i) => (i > 6 && i < CONTACT ? at((i - CONTACT) * FRAME_SEC) : null))

describe('來球的實測', () => {
  it('由擊球前的球還原球速，並沿重力拋物線延伸到九宮格平面', () => {
    const incoming = fitIncomingBall(ball, CONTACT, FRAME_SEC)!
    const cross = incoming.crossZ(-0.2)
    expect(cross.distanceTo(at(1 / 14))).toBeLessThan(1e-6)
    expect(incoming.speedKmh).toBeCloseTo(Math.hypot(1.5, 4, 14) * 3.6)
    expect(incomingMetrics(incoming, -0.2).map(m => m.key)).toEqual(['ball_speed', 'plate_height', 'plate_side'])
  })

  it('擊球前量到的球太少時不推估', () => {
    expect(fitIncomingBall(ball.map((p, i) => (i > 16 ? p : null)), CONTACT, FRAME_SEC)).toBeNull()
    expect(incomingMetrics(null, -0.2)).toEqual([])
  })
})

describe('投手動作數據', () => {
  it('出手高度取手腕、跨步取兩腳踝水平距離，缺測的項目不回傳', () => {
    const frames = Array.from({ length: 50 }, (_, i) => {
      const points: Array<[number, number, number] | null> = Array.from<[number, number, number] | null>({ length: 17 }).fill(null)
      points[9] = [0, -4 * i, 160]
      return { timestampMs: i * 4, points }
    })
    expect(pitcherMetrics(frames, 100, true).map(m => m.key)).toEqual(['release_height'])
    frames.forEach((f) => {
      f.points[15] = [0, 0, 8]
      f.points[16] = [30, -40, 8]
    })
    expect(pitcherMetrics(frames, 100, true)[1]).toMatchObject({ key: 'stride_length', value: 50 })
  })
})
