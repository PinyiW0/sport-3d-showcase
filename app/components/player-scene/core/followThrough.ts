/**
 * 量測資料前後的補間動作（純函式，three 座標、公尺、毫秒）。
 * 資料只錄到動作的一段，沒有資料的時間如果停在最後一幀，球員會像突然定格。
 * - 資料之前：打者等球時的重心晃動與球棒擺動，越接近資料開頭越小，剛好接上第一幀。
 * - 資料之後：先順著原本的速度滑一小段，再走到收尾姿勢，之後維持呼吸的起伏。
 * 這些都是模擬，不是量測；資料本身那一段原封不動。
 */
import type { PoseFrameVec } from './types'
import { Vector3 } from 'three'

/** 人體 17 點，後面可再接球棒兩點（握把端、棒頭） */
type Pose = Array<Vector3 | null>

export const KNOB = 17
export const BAT_HEAD = 18

const STEP_MS = 8
/** 從最後幾毫秒估計離開資料時的速度 */
const VELOCITY_WINDOW_MS = 40
/** 慣性多快消失 */
const COAST_SEC = 0.12
const MAX_JOINT_SPEED = 2.5
const SETTLE_SEC = 0.95
/** 腳比身體早到定位 */
const STEP_SEC = 0.5
const STEP_LIFT_M = 0.07
const BREATH_SEC = 3.4
const BREATH_M = 0.006
const HEAD_TURN_MAX_RAD = 1.1

const HEAD = [0, 1, 2, 3, 4]
/** 骨頭長度要維持的關節：[起點, 終點]，由近到遠 */
const ARM_BONES = [[5, 7], [7, 9], [6, 8], [8, 10]] as const
const UP = new Vector3(0, 1, 0)

function smooth(t: number): number {
  const s = Math.min(Math.max(t, 0), 1)
  return s * s * (3 - 2 * s)
}

function lastKnown(frames: readonly PoseFrameVec[]): Pose {
  return frames[0]!.points.map((_, k) => {
    for (let i = frames.length - 1; i >= 0; i--) {
      const p = frames[i]!.points[k]
      if (p)
        return p.clone()
    }
    return null
  })
}

function exitVelocity(frames: readonly PoseFrameVec[], last: Pose): Vector3[] {
  const end = frames.at(-1)!
  const from = frames.findLast(f => end.timestampMs - f.timestampMs >= VELOCITY_WINDOW_MS) ?? end
  const sec = (end.timestampMs - from.timestampMs) / 1000
  return last.map((_, k) => {
    const a = from.points[k]
    const b = end.points[k]
    if (!a || !b || sec <= 0)
      return new Vector3()
    const velocity = b.clone().sub(a).divideScalar(sec)
    return k === BAT_HEAD ? velocity : velocity.clampLength(0, MAX_JOINT_SPEED)
  })
}

const mid = (a: Vector3, b: Vector3): Vector3 => a.clone().add(b).multiplyScalar(0.5)

/** 身體的正面與左手邊（水平單位向量） */
function facing(pose: Pose): { front: Vector3, left: Vector3 } {
  const left = pose[11]!.clone().sub(pose[12]!).setY(0).normalize()
  return { front: new Vector3().crossVectors(left, UP).normalize(), left }
}

/** 臉部五點相對於兩肩中點的位置：左右、上下、前後 */
const FACE = [[0, 0.135, 0.14], [0.03, 0.17, 0.12], [-0.03, 0.17, 0.12], [0.075, 0.13, 0.03], [-0.075, 0.13, 0.03]] as const

/** 頭抬平，再以脖子為中心轉向 lookAt，最多轉 HEAD_TURN_MAX_RAD */
function placeHead(pose: Pose, front: Vector3, left: Vector3, lookAt: Vector3): void {
  const neck = mid(pose[5]!, pose[6]!)
  FACE.forEach(([x, y, z], k) => pose[k]?.copy(neck).addScaledVector(left, x).addScaledVector(UP, y).addScaledVector(front, z))
  const ears = mid(pose[3]!, pose[4]!)
  const gaze = pose[0]!.clone().sub(ears).setY(0)
  const want = lookAt.clone().sub(ears).setY(0)
  const angle = Math.atan2(gaze.z * want.x - gaze.x * want.z, gaze.dot(want))
  const turn = Math.min(Math.max(angle, -HEAD_TURN_MAX_RAD), HEAD_TURN_MAX_RAD)
  for (const k of HEAD)
    pose[k]?.sub(neck).applyAxisAngle(UP, turn).add(neck)
}

function along(from: Vector3, length: number, ...parts: Array<[Vector3, number]>): Vector3 {
  const direction = new Vector3()
  for (const [axis, amount] of parts)
    direction.addScaledVector(axis, amount)
  return from.clone().addScaledVector(direction.normalize(), length)
}

const bone = (pose: Pose, a: number, b: number): number => pose[a]!.distanceTo(pose[b]!)

/** 投手收尾：後腳跨到旁邊站穩、面向本壘微蹲、雙手收到腹前，看著球 */
export function pitcherFinish(last: Pose, throwsLeft: boolean, ankleY: (x: number, z: number, side: 0 | 1) => number, lookAt: Vector3): Pose {
  const pose = last.map(p => p?.clone() ?? null)
  const front = new Vector3(0, 0, 1)
  const left = new Vector3(1, 0, 0)
  const trail = throwsLeft ? 0 : 1
  const planted = pose[throwsLeft ? 16 : 15]!
  const ankle = planted.clone().addScaledVector(left, throwsLeft ? 0.5 : -0.5)
  ankle.y = ankleY(ankle.x, ankle.z, trail)
  pose[15 + trail]!.copy(ankle)

  const hipHalf = bone(last, 11, 12) / 2
  const shoulderHalf = Math.max(bone(last, 5, 6) / 2, 0.16)
  const torso = mid(last[5]!, last[6]!).distanceTo(mid(last[11]!, last[12]!))
  const leg = Math.min(bone(last, 11, 13) + bone(last, 13, 15), bone(last, 12, 14) + bone(last, 14, 16))
  const feet = mid(pose[15]!, pose[16]!)
  const hips = feet.clone().addScaledVector(front, -0.08)
  hips.y = feet.y + leg * 0.9
  const chest = along(hips, torso, [UP, 1], [front, 0.36])
  for (const side of [0, 1] as const) {
    const out = side === 0 ? 1 : -1
    pose[11 + side]!.copy(hips).addScaledVector(left, out * hipHalf)
    pose[5 + side]!.copy(chest).addScaledVector(left, out * shoulderHalf)
    pose[13 + side]!.copy(mid(pose[11 + side]!, pose[15 + side]!)).addScaledVector(front, 0.13).addScaledVector(left, out * 0.03)
    pose[7 + side]!.copy(along(pose[5 + side]!, bone(last, 5 + side, 7 + side), [UP, -0.9], [left, out * 0.32], [front, 0.12]))
    pose[9 + side]!.copy(along(pose[7 + side]!, bone(last, 7 + side, 9 + side), [front, 0.9], [left, out * -0.42], [UP, 0.05]))
  }
  placeHead(pose, front, left, lookAt)
  return pose
}

/** 打者收尾：站直、手臂垂下、球棒斜斜放低，看著球飛出去的方向 */
export function batterFinish(last: Pose, batHand: 0 | 1, lookAt: Vector3): Pose {
  const pose = last.map(p => p?.clone() ?? null)
  const { front, left } = facing(last)
  for (const side of [0, 1] as const) {
    const out = side === 0 ? 1 : -1
    const holds = side === batHand
    pose[7 + side]!.copy(along(pose[5 + side]!, bone(last, 5 + side, 7 + side), [UP, -0.95], [left, out * 0.24], [front, holds ? 0.12 : 0.02]))
    pose[9 + side]!.copy(along(pose[7 + side]!, bone(last, 7 + side, 9 + side), [UP, -0.85], [left, out * 0.05], [front, holds ? 0.5 : 0.3]))
  }
  const wrist = pose[9 + batHand]!
  const out = batHand === 0 ? 1 : -1
  if (last[KNOB] && last[BAT_HEAD]) {
    pose[KNOB]!.copy(along(wrist, last[9 + batHand]!.distanceTo(last[KNOB]!), [front, -0.2], [UP, -0.4], [left, out * 0.2]))
    pose[BAT_HEAD]!.copy(along(pose[KNOB]!, bone(last, KNOB, BAT_HEAD), [front, 0.72], [UP, -0.62], [left, out * 0.3]))
  }
  placeHead(pose, front, left, lookAt)
  return pose
}

/** 線性混合會讓手臂變短，把每一段拉回原本的長度 */
function keepLengths(pose: Pose, last: Pose): void {
  const fix = (a: number, b: number, length: number) => {
    const from = pose[a]
    const to = pose[b]
    if (from && to)
      to.sub(from).setLength(length).add(from)
  }
  for (const [a, b] of ARM_BONES) {
    if (last[a] && last[b])
      fix(a, b, bone(last, a, b))
  }
  if (last[KNOB] && last[BAT_HEAD])
    fix(KNOB, BAT_HEAD, bone(last, KNOB, BAT_HEAD))
}

/** 高度越高晃得越多：腳踝不動、肩膀以上最多 */
function swayWeight(pose: Pose, k: number): number {
  const ground = Math.min(pose[15]?.y ?? 0, pose[16]?.y ?? 0)
  const top = Math.max(pose[5]?.y ?? 1, pose[6]?.y ?? 1)
  return k === 15 || k === 16 ? 0 : Math.min(Math.max((pose[k]!.y - ground) / Math.max(top - ground, 0.1), 0), 1)
}

/** 在資料後面接上收尾動作，直到 endMs */
export function appendFinish(frames: readonly PoseFrameVec[], endMs: number, finish: (last: Pose) => Pose): PoseFrameVec[] {
  const startMs = frames.at(-1)?.timestampMs ?? 0
  if (frames.length === 0 || endMs <= startMs)
    return [...frames]
  const last = lastKnown(frames)
  // 收尾姿勢需要完整的身體；缺點就維持原本的資料
  if (last.slice(0, 17).includes(null))
    return [...frames]
  const velocity = exitVelocity(frames, last)
  const target = finish(last)
  const extra: PoseFrameVec[] = []
  for (let ms = startMs + STEP_MS; ms < endMs + STEP_MS; ms += STEP_MS) {
    const t = (ms - startMs) / 1000
    const coast = COAST_SEC * (1 - Math.exp(-t / COAST_SEC))
    const breath = Math.sin((t / BREATH_SEC) * Math.PI * 2) * BREATH_M * smooth(t / SETTLE_SEC)
    const points = last.map((p, k) => {
      const goal = target[k]
      if (!p || !goal)
        return null
      const isFoot = k === 15 || k === 16
      const progress = smooth(t / (isFoot ? STEP_SEC : SETTLE_SEC))
      const out = p.clone().addScaledVector(velocity[k]!, coast).lerp(goal, progress)
      if (isFoot)
        out.y = p.y + (goal.y - p.y) * progress + Math.sin(progress * Math.PI) * Math.min(Math.hypot(goal.x - p.x, goal.z - p.z) / 0.3, 1) * STEP_LIFT_M
      else
        out.y += breath * swayWeight(target, k)
      return out
    })
    keepLengths(points, last)
    extra.push({ timestampMs: ms, points })
  }
  return [...frames, ...extra]
}

const SWAY_SEC = 1.9
const SWAY_M = 0.014
const WAGGLE_SEC = 0.95
const WAGGLE_RAD = 0.13
/** 等球時球棒往離開頭的方向多張開一點：資料第一幀的球棒離頭盔不到 1 公分，直接晃會插進去 */
const CLEAR_HEAD_RAD = 0.17
/** 接近資料開頭時，晃動在這段時間內收到 0 */
const QUIET_SEC = 0.5

/** 繞著這個軸轉，球棒會離頭越來越遠；缺少耳朵或球棒時回傳 null */
function awayFromHeadAxis(pose: Pose): Vector3 | null {
  const [earL, earR, knob, head] = [pose[3], pose[4], pose[KNOB], pose[BAT_HEAD]]
  if (!earL || !earR || !knob || !head)
    return null
  const shaft = head.clone().sub(knob).normalize()
  const away = knob.clone().sub(mid(earL, earR))
  away.addScaledVector(shaft, -away.dot(shaft))
  return away.lengthSq() > 1e-8 ? shaft.cross(away).normalize() : null
}

/** 在資料前面接上等球的小動作，從 startMs 開始 */
export function prependStance(frames: readonly PoseFrameVec[], startMs: number): PoseFrameVec[] {
  const first = frames[0]
  if (!first || startMs >= first.timestampMs || !first.points[11] || !first.points[12])
    return [...frames]
  const base = first.points
  const { front, left } = facing(base)
  const knob = base[KNOB]
  const clearAxis = awayFromHeadAxis(base)
  const extra: PoseFrameVec[] = []
  for (let ms = startMs; ms < first.timestampMs; ms += STEP_MS) {
    const t = (first.timestampMs - ms) / 1000
    const fade = smooth(t / QUIET_SEC)
    const shift = Math.sin((t / SWAY_SEC) * Math.PI * 2) * SWAY_M * fade
    const dip = (Math.cos((t / SWAY_SEC) * Math.PI * 4) - 1) * 0.003 * fade
    const points = base.map((p, k) => p && p.clone().addScaledVector(left, shift * swayWeight(base, k)).addScaledVector(UP, dip * swayWeight(base, k)))
    // 球棒繞著握把畫小圈
    const head = points[BAT_HEAD]
    if (knob && head) {
      const angle = (t / WAGGLE_SEC) * Math.PI * 2
      const pivot = points[KNOB]!
      head.sub(pivot).applyAxisAngle(left, Math.sin(angle) * WAGGLE_RAD * fade).applyAxisAngle(front, (Math.cos(angle) - 1) * WAGGLE_RAD * 0.5 * fade)
      if (clearAxis)
        head.applyAxisAngle(clearAxis, CLEAR_HEAD_RAD * fade)
      head.add(pivot)
    }
    extra.push({ timestampMs: ms, points })
  }
  return [...extra, ...frames]
}
