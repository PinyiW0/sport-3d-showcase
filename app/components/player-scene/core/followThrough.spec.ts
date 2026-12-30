import type { PoseFrameVec } from './types'
import { Line3, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { appendFinish, BAT_HEAD, batterFinish, KNOB, pitcherFinish, prependStance } from './followThrough'

// 面向 +Z 站著的人（左手邊 +X），每毫秒整個人往 +Z 移動一點
const STANDING: Array<[number, number, number]> = [
  [0, 1.55, 0.12],
  [0.03, 1.6, 0.1],
  [-0.03, 1.6, 0.1],
  [0.07, 1.57, 0],
  [-0.07, 1.57, 0],
  [0.18, 1.4, 0],
  [-0.18, 1.4, 0],
  [0.25, 1.15, 0],
  [-0.25, 1.15, 0],
  [0.2, 1.1, 0.25],
  [-0.2, 1.1, 0.25],
  [0.1, 0.9, 0],
  [-0.1, 0.9, 0],
  [0.1, 0.5, 0.05],
  [-0.1, 0.5, 0.05],
  [0.12, 0.1, -0.3],
  [-0.12, 0.1, 0],
  [0.2, 1.05, 0.3],
  [0.2, 1.7, 0.8],
]
const frames: PoseFrameVec[] = Array.from({ length: 11 }, (_, i) => ({
  timestampMs: i * 8,
  points: STANDING.map(([x, y, z]) => new Vector3(x, y, z + i * 0.004)),
}))
const lookAt = new Vector3(20, 0, 20)

function biggestJump(series: PoseFrameVec[]): number {
  return Math.max(...series.slice(1).flatMap((f, i) => f.points.map((p, k) => p!.distanceTo(series[i]!.points[k]!))))
}

describe('資料以外時間的動作', () => {
  it('量測的那一段原封不動', () => {
    const extended = appendFinish(prependStance(frames, -1000), 2000, last => batterFinish(last, 0, lookAt))
    expect(extended.filter(f => f.timestampMs >= 0 && f.timestampMs <= 80)).toEqual(frames)
    expect(extended[0]!.timestampMs).toBe(-1000)
    expect(extended.at(-1)!.timestampMs).toBeGreaterThanOrEqual(2000)
  })

  it('接縫處與整段都沒有瞬間跳動', () => {
    expect(biggestJump(appendFinish(frames, 2000, last => batterFinish(last, 0, lookAt)))).toBeLessThan(0.04)
    expect(biggestJump(appendFinish(frames, 2000, last => pitcherFinish(last, true, () => 0.1, lookAt)))).toBeLessThan(0.04)
    expect(biggestJump(prependStance(frames, -2000))).toBeLessThan(0.02)
  })

  it('等球時球棒不會比資料第一幀更靠近頭', () => {
    // 球棒貼著後腦勺往上
    const close = frames.map(f => ({ ...f, points: f.points.map((p, k) => (k === KNOB ? new Vector3(0.1, 1.2, -0.2) : k === BAT_HEAD ? new Vector3(-0.1, 2, -0.1) : p)) }))
    const gap = ({ points }: PoseFrameVec) => {
      const ears = points[3]!.clone().add(points[4]!).multiplyScalar(0.5)
      return new Line3(points[KNOB]!, points[BAT_HEAD]!).closestPointToPoint(ears, true, new Vector3()).distanceTo(ears)
    }
    const waiting = prependStance(close, -3000).filter(f => f.timestampMs < 0)
    expect(Math.min(...waiting.map(gap))).toBeGreaterThanOrEqual(gap(close[0]!) - 1e-3)
  })

  it('手臂與球棒的長度不變', () => {
    const end = appendFinish(frames, 600, last => batterFinish(last, 0, lookAt)).at(-1)!.points
    for (const [a, b] of [[5, 7], [7, 9], [KNOB, BAT_HEAD]] as const)
      expect(end[a]!.distanceTo(end[b]!)).toBeCloseTo(frames[0]!.points[a]!.distanceTo(frames[0]!.points[b]!), 4)
  })

  it('投手收尾時後腳落地、支撐腳不動', () => {
    const end = appendFinish(frames, 2000, last => pitcherFinish(last, true, () => 0.1, lookAt)).at(-1)!.points
    const plantedFoot = frames.at(-1)!.points[16]!
    expect(end[16]!.distanceTo(plantedFoot)).toBeLessThan(1e-6)
    expect(end[15]!.x - end[16]!.x).toBeCloseTo(0.5)
    expect(end[15]!.y).toBeCloseTo(0.1)
  })

  it('打者收尾時球棒放低、頭轉向球飛的方向', () => {
    const end = appendFinish(frames, 2000, last => batterFinish(last, 0, lookAt)).at(-1)!.points
    expect(end[BAT_HEAD]!.y).toBeLessThan(end[KNOB]!.y)
    expect(end[BAT_HEAD]!.y).toBeGreaterThan(0)
    expect(end[0]!.x).toBeGreaterThan(0.05)
  })

  it('缺少身體關節時不補動作', () => {
    const missing = frames.map(f => ({ ...f, points: f.points.map((p, k) => (k === 7 ? null : p)) }))
    expect(appendFinish(missing, 2000, last => batterFinish(last, 0, lookAt))).toHaveLength(frames.length)
  })
})
