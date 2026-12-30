/**
 * 打者握棒：球棒位置（bat_knob／bat_head）與手腕位置來自不同的量測，揮棒後段可能差 30 cm。
 * 這個檔案算「要不要吸到球棒上、吸多少」與兩骨 IK；手掌怎麼轉、怎麼放見 gripPose.ts。
 *
 * - 下手（靠近握把尾端）握在 knob 往 head 約 6 cm，上手約 15 cm（手掌中心的位置）；哪隻是下手由整段距離中位數決定，之後固定。
 * - 只在原始手腕離目標 < 40 cm 時才吸附，權重由距離平滑地從 1（≤ 18 cm）降到 0（≥ 40 cm）；
 *   揮棒後段實測手與棒差到約 30 cm，原定的 25 cm 吸不到，所以放寬。
 *   放棒之後手不會被拉過去。
 * - 手肘彎曲方向沿用資料手肘（pole）；手肘位置也用同一個權重與資料手肘混合，權重為 0 時完全不動。
 */
import { Vector3 } from 'three'

/** 下手、上手在球棒軸線上離 knob 的距離（公尺） */
export const GRIP_OFFSET_LOWER_M = 0.06
export const GRIP_OFFSET_UPPER_M = 0.15
/** 吸附距離：≤ FULL 時權重 1，≥ MAX 時權重 0，中間平滑過渡 */
export const GRIP_FULL_DISTANCE_M = 0.18
export const GRIP_MAX_DISTANCE_M = 0.4

/** 原始手腕到目標的距離 → 吸附權重（smoothstep，0 到 1） */
export function gripWeight(distanceM: number): number {
  if (distanceM <= GRIP_FULL_DISTANCE_M)
    return 1
  if (distanceM >= GRIP_MAX_DISTANCE_M)
    return 0
  const t = (GRIP_MAX_DISTANCE_M - distanceM) / (GRIP_MAX_DISTANCE_M - GRIP_FULL_DISTANCE_M)
  return t * t * (3 - 2 * t)
}

/**
 * 兩骨 IK：肩 → 肘 → 腕，骨長 upper、lower，求手腕在 target 時的手肘位置。
 * 超出可及範圍時手腕停在最遠處。pole 是資料手肘，決定手肘往哪側凸。
 * 回傳 { elbow, wrist }（新向量）。
 */
export function solveTwoBone(
  shoulder: Vector3,
  target: Vector3,
  pole: Vector3,
  upper: number,
  lower: number,
): { elbow: Vector3, wrist: Vector3 } {
  const toTarget = target.clone().sub(shoulder)
  const maxReach = (upper + lower) * 0.999
  const minReach = Math.abs(upper - lower) * 1.001 + 1e-6
  const dist = Math.min(Math.max(toTarget.length(), minReach), maxReach)
  const dir = toTarget.lengthSq() > 0 ? toTarget.normalize() : new Vector3(0, -1, 0)
  const wrist = shoulder.clone().addScaledVector(dir, dist)

  const along = (upper * upper - lower * lower + dist * dist) / (2 * dist)
  const height = Math.sqrt(Math.max(upper * upper - along * along, 0))
  const poleVec = pole.clone().sub(shoulder)
  const side = poleVec.addScaledVector(dir, -poleVec.dot(dir))
  if (side.lengthSq() < 1e-10)
    side.set(0, -1, 0).addScaledVector(dir, dir.y) // 資料手肘剛好在軸線上：退回「往下」
  side.normalize()
  const elbow = shoulder.clone().addScaledVector(dir, along).addScaledVector(side, height)
  return { elbow, wrist }
}

/**
 * 整段序列中哪隻手是下手（靠近 knob）：回傳 'left' | 'right'。
 * 以每幀「左腕到 knob」與「右腕到 knob」比較、多數決。
 */
export function pickLowerHand(
  leftWrists: ReadonlyArray<Vector3 | null>,
  rightWrists: ReadonlyArray<Vector3 | null>,
  knobs: ReadonlyArray<Vector3 | null>,
): 'left' | 'right' {
  let left = 0
  let right = 0
  for (let i = 0; i < knobs.length; i++) {
    const k = knobs[i]
    const l = leftWrists[i]
    const r = rightWrists[i]
    if (!k || !l || !r)
      continue
    if (l.distanceTo(k) <= r.distanceTo(k))
      left++
    else
      right++
  }
  return left >= right ? 'left' : 'right'
}
