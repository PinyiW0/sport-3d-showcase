/** 依時間取姿勢，以及從姿勢推出身高、腳踝高度 */
import type { Object3D } from 'three'
import type { PoseFrameVec } from './types'
import { Vector3 } from 'three'
import { DEFAULT_BONE_MAP } from './poseRetarget'

/** COCO-17 的髖（11、12）：假陰影跟著髖中點走 */
export const L_HIP = 11

export const R_HIP = 12

/** 手臂的 COCO 索引：[肩, 肘, 腕]，左、右 */
export const ARM_JOINTS = [[5, 7, 9], [6, 8, 10]] as const

/** 投球手同側的腳是軸心腳（左投 = 左腳 15，右投 = 右腳 16） */
export const L_ANKLE = 15

export const R_ANKLE = 16

/** 資料座標（cm、z-up）→ three（m、y-up） */
export function toVec(p: readonly [number, number, number]): Vector3 {
  return new Vector3(p[0], p[2], -p[1]).multiplyScalar(0.01)
}

/** 最後一個 timestampMs ≤ tMs 的索引（frames 依時間遞增）；早於首幀回 0 */
export function floorIndex(frames: readonly { timestampMs: number }[], tMs: number): number {
  let lo = 0
  let hi = frames.length - 1
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (frames[mid]!.timestampMs <= tMs)
      lo = mid
    else
      hi = mid - 1
  }
  return lo
}

/** 取樣 frames 在 tMs 的各點，前後幀線性內插（慢動作不會一格一格頓）；範圍外停在首／末幀 */
export function samplePose(frames: readonly PoseFrameVec[], tMs: number, out: Array<Vector3 | null>): void {
  const last = frames.length - 1
  const i = floorIndex(frames, tMs)
  const a = frames[i]!
  const b = frames[Math.min(i + 1, last)]!
  const span = b.timestampMs - a.timestampMs
  const t = span > 0 ? Math.min(Math.max((tMs - a.timestampMs) / span, 0), 1) : 0
  for (let k = 0; k < a.points.length; k++) {
    const pa = a.points[k]
    const pb = b.points[k]
    if (!pa || !pb) {
      // 只有一端有值（或都沒有）：複製進自己的槽位，不直接引用序列裡的向量（之後會被改寫）
      const only = pa ?? pb
      out[k] = only ? (out[k] ?? new Vector3()).copy(only) : null
      continue
    }
    out[k] = (out[k] ?? new Vector3()).lerpVectors(pa, pb, t)
  }
}

/** 由骨架各段長度估身高（公尺）：踝→膝→髖→肩（左右平均）＋肩中點→鼻，再加腳踝離地與鼻子到頭頂 */
export function estimateHeightM(points: ReadonlyArray<Vector3 | null>): number {
  const length = (a: number, b: number): number | null => {
    const pa = points[a]
    const pb = points[b]
    return pa && pb ? pa.distanceTo(pb) : null
  }
  const pairs: Array<[number, number, number, number]> = [[15, 13, 16, 14], [13, 11, 14, 12], [11, 5, 12, 6]]
  let total = 0
  for (const [a, b, c, d] of pairs) {
    const left = length(a, b)
    const right = length(c, d)
    if (left == null || right == null)
      return 1.75
    total += (left + right) / 2
  }
  const nose = points[0]
  const ls = points[5]
  const rs = points[6]
  if (!nose || !ls || !rs)
    return 1.75
  return total + ls.clone().add(rs).multiplyScalar(0.5).distanceTo(nose) + 0.08 + 0.11
}

/** 打擊區是平的 */
export function flatGround(): number {
  return 0
}

/** 模型 rest pose 的腳踝骨離地高度（公尺）；找不到骨頭時用 0.08 */
export function restAnkleHeight(root: Object3D): number {
  root.updateWorldMatrix(true, true)
  const foot = root.getObjectByName(DEFAULT_BONE_MAP.LeftFoot)
  return foot ? foot.getWorldPosition(new Vector3()).y : 0.08
}
