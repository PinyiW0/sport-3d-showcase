/**
 * 從打者資料裡「擊球前的球」量出來球（純函式，three 座標、公尺、秒）。
 * 前後、左右當成等速，高低只受重力；用最小平方法配出擊球那一刻的位置與速度。
 */
import { Vector3 } from 'three'

const GRAVITY = 9.81
/** 只取擊球前最後幾格：離本壘越近越準，太早的格子左右誤差大 */
const FIT_FRAMES = 10
const MIN_FRAMES = 5

export interface IncomingBall {
  speedKmh: number
  /** 擊球那一刻的速度（公尺／秒） */
  velocity: Vector3
  /** 照量到的速度飛下去，穿過 z 平面時的位置；在擊球點後方的是推估 */
  crossZ: (z: number) => Vector3
}

function fitLine(xs: readonly number[], ys: readonly number[]): { at0: number, slope: number } {
  const mx = xs.reduce((a, b) => a + b, 0) / xs.length
  const my = ys.reduce((a, b) => a + b, 0) / ys.length
  const slope = xs.reduce((sum, x, i) => sum + (x - mx) * (ys[i]! - my), 0) / xs.reduce((sum, x) => sum + (x - mx) ** 2, 0)
  return { at0: my - slope * mx, slope }
}

/** contactFrame 之前量到球的格數不夠，或球不是朝本壘飛來時回傳 null */
export function fitIncomingBall(ball: ReadonlyArray<Vector3 | null>, contactFrame: number, frameSec: number): IncomingBall | null {
  const times: number[] = []
  const seen: Vector3[] = []
  for (let i = contactFrame - 1; i >= Math.max(contactFrame - 2 * FIT_FRAMES, 0) && seen.length < FIT_FRAMES; i--) {
    const at = ball[i]
    if (at) {
      times.push((i - contactFrame) * frameSec)
      seen.push(at)
    }
  }
  if (seen.length < MIN_FRAMES)
    return null
  const x = fitLine(times, seen.map(p => p.x))
  const y = fitLine(times, seen.map((p, i) => p.y + GRAVITY * times[i]! ** 2 / 2))
  const z = fitLine(times, seen.map(p => p.z))
  if (z.slope <= 0)
    return null
  const position = (t: number) => new Vector3(x.at0 + x.slope * t, y.at0 + y.slope * t - GRAVITY * t * t / 2, z.at0 + z.slope * t)
  return {
    velocity: new Vector3(x.slope, y.slope, z.slope),
    speedKmh: Math.hypot(x.slope, y.slope, z.slope) * 3.6,
    crossZ: plane => position((plane - z.at0) / z.slope),
  }
}
