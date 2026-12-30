/** 投球數據（純函式）：投手動作由骨架量出來，來球由打者資料裡的球量出來。兩者不是同一球 */
import type { IncomingBall } from './incomingBall'
import type { PoseFrame } from './types'

export type PitchMetricKey = 'ball_speed' | 'plate_height' | 'plate_side' | 'release_height' | 'stride_length'

export interface PitchMetricValue {
  key: PitchMetricKey
  value: number
  unit: string
}

const L_WRIST = 9
const R_WRIST = 10
const L_ANKLE = 15
const R_ANKLE = 16
/** 跨步距離只看出手前後這段（毫秒） */
const WINDOW_MS = { before: 300, after: 60 }

/** frames 是資料原始座標（cm、z 向上）；缺的項目不回傳，不補 0 */
export function pitcherMetrics(frames: readonly PoseFrame[], releaseMs: number, throwsLeft: boolean): PitchMetricValue[] {
  const wrist = throwsLeft ? L_WRIST : R_WRIST
  const near = frames.filter(f => f.timestampMs >= releaseMs - WINDOW_MS.before && f.timestampMs <= releaseMs + WINDOW_MS.after)
  const metrics: PitchMetricValue[] = []
  const release = near.reduce<PoseFrame | null>((best, f) =>
    best && Math.abs(best.timestampMs - releaseMs) <= Math.abs(f.timestampMs - releaseMs) ? best : f, null)
  const height = release?.points[wrist]?.[2]
  if (height != null)
    metrics.push({ key: 'release_height', value: height, unit: 'cm' })

  const strides = near.flatMap(({ points }) => {
    const [l, r] = [points[L_ANKLE], points[R_ANKLE]]
    return l && r ? [Math.hypot(l[0] - r[0], l[1] - r[1])] : []
  })
  if (strides.length > 0)
    metrics.push({ key: 'stride_length', value: Math.max(...strides), unit: 'cm' })
  return metrics
}

/** 來球球速（實測）與進壘位置（推估）；planeZ 是九宮格平面，高低從地面算起，左右以本壘板中線為 0 */
export function incomingMetrics(incoming: IncomingBall | null, planeZ: number): PitchMetricValue[] {
  if (!incoming)
    return []
  const cross = incoming.crossZ(planeZ)
  return [
    { key: 'ball_speed', value: incoming.speedKmh, unit: 'km/h' },
    { key: 'plate_height', value: cross.y * 100, unit: 'cm' },
    { key: 'plate_side', value: cross.x * 100, unit: 'cm' },
  ]
}
