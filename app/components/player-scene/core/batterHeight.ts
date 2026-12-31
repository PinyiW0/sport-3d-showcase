/** 打者身高：由骨架估算，或依輸入的身高縮放人物 */
import type { PoseFrameVec } from './types'
import { Line3, Vector3 } from 'three'
import { estimateHeightM, L_HIP, R_HIP } from './poseSampling'

/** 可輸入的身高範圍（cm）：跟著骨架估出的身高走，差太多時手會搆不到實測位置的球棒 */
export function heightRangeCm(estimatedCm: number): [number, number] {
  return [Math.round(estimatedCm * 0.82), Math.round(estimatedCm * 1.12)]
}

/** 每一格都估一次再取中位數，單一格的骨架誤差才不會影響九宮格高度 */
export function medianHeightM(frames: readonly PoseFrameVec[]): number {
  const heights = frames.map(frame => estimateHeightM(frame.points)).sort((a, b) => a - b)
  return heights[heights.length >> 1] ?? 1.75
}

/** 縮放的中心：擊球那一格骨盆正下方的地面，人才會留在原本站的位置 */
export function heightPivot(frame: PoseFrameVec): Vector3 {
  const l = frame.points[L_HIP]
  const r = frame.points[R_HIP]
  return l && r ? new Vector3((l.x + r.x) / 2, 0, (l.z + r.z) / 2) : new Vector3()
}

/** 整個人依比例放大或縮小，腳仍踩在地面 */
export function scaleFrames(frames: readonly PoseFrameVec[], ratio: number, pivot: Vector3): PoseFrameVec[] {
  return frames.map(frame => ({
    ...frame,
    points: frame.points.map(p => p && p.clone().sub(pivot).multiplyScalar(ratio).add(pivot)),
  }))
}

/** 擊球前後多久內，球棒要對準原本的擊球位置 */
const AIM_MS = 100

/**
 * 人縮放後，握把跟著手移動，手臂才不會硬伸去搆原本的球棒；
 * 擊球前後讓球棒轉向，打到球的那一段仍經過實測的位置。
 */
export function moveBatWithHands(bat: readonly PoseFrameVec[], ratio: number, pivot: Vector3, contactFrame: number, contact: Vector3): PoseFrameVec[] {
  const [knobAt, headAt] = bat[contactFrame]?.points ?? []
  const contactMs = bat[contactFrame]?.timestampMs ?? 0
  // 擊球點在球棒上離握把多遠
  const reach = knobAt && headAt
    ? new Line3(knobAt, headAt).closestPointToPoint(contact, true, new Vector3()).distanceTo(knobAt)
    : 0
  return bat.map((frame) => {
    const [knob, head] = frame.points
    if (!knob || !head)
      return frame
    const length = knob.distanceTo(head)
    const along = head.clone().sub(knob).normalize()
    const moved = knob.clone().sub(pivot).multiplyScalar(ratio).add(pivot)
    const aim = knob.clone().addScaledVector(along, reach).sub(moved).normalize()
    const weight = reach > 0 ? Math.exp(-(((frame.timestampMs - contactMs) / AIM_MS) ** 2)) : 0
    return { ...frame, points: [moved, moved.clone().addScaledVector(along.lerp(aim, weight).normalize(), length)] }
  })
}
