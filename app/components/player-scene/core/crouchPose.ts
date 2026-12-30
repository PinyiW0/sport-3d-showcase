/**
 * 捕手的姿勢（純函式，three 座標、公尺）：沒有捕手的量測資料，用「腳、髖、手的位置」反推關節。
 * 輸出 COCO-17，與資料裡的球員走同一套骨架驅動。捕手面向投手（-Z），所以左手邊是 -X。
 */
import { Vector3 } from 'three'
import { solveTwoBone } from './gripIk'

/** 身體各段長度（公尺），由量測過的球員取得，模型才不會被拉長 */
export interface BodyLengths {
  thigh: number
  shin: number
  torso: number
  upperArm: number
  foreArm: number
  shoulderHalf: number
  hipHalf: number
}

export interface CrouchSpec {
  /** 兩髖中點 */
  hip: Vector3
  /** 上身往前傾幾弧度 */
  lean: number
  /** 上身往一壘側（+X）傾幾弧度 */
  sway?: number
  /** 兩腳踝離中線的距離、比髖往前多少、離地多高 */
  stance: { half: number, forward: number, height: number }
  /** 戴手套那隻手（左手）的手腕位置；右手固定搭在右大腿上 */
  mitt: Vector3
}

export function measureBody(points: ReadonlyArray<Vector3 | null>): BodyLengths | null {
  const pair = (a: number, b: number): number => {
    const from = points[a]
    const to = points[b]
    return from && to ? from.distanceTo(to) : Number.NaN
  }
  const both = (a: number, b: number): number => (pair(a, b) + pair(a + 1, b + 1)) / 2
  const middle = (a: number): Vector3 | null => {
    const l = points[a]
    const r = points[a + 1]
    return l && r ? l.clone().add(r).multiplyScalar(0.5) : null
  }
  const shoulders = middle(5)
  const hips = middle(11)
  const body = {
    thigh: both(11, 13),
    shin: both(13, 15),
    torso: shoulders && hips ? shoulders.distanceTo(hips) : Number.NaN,
    upperArm: both(5, 7),
    foreArm: both(7, 9),
    shoulderHalf: pair(5, 6) / 2,
    hipHalf: pair(11, 12) / 2,
  }
  return Object.values(body).every(Number.isFinite) ? body : null
}

/** 右手掌順著大腿表面往下傾幾弧度（量過手指與褲子表面的距離後調出來的） */
const HAND_TILT = 0.19

/** 大腿的方向（髖 → 膝）與壓向大腿的方向 */
function thighFrame(hip: Vector3, knee: Vector3): { along: Vector3, palm: Vector3 } {
  const along = knee.clone().sub(hip).normalize()
  const palm = new Vector3(0, -1, 0).addScaledVector(along, along.y).normalize()
  return { along, palm }
}

/**
 * 右手搭在大腿上的朝向：手掌平貼大腿表面，手指才不會插進大腿；
 * 左右方向介於前臂與大腿之間，手腕才不會往側邊折。
 */
export function restingHand(points: ReadonlyArray<Vector3>): { along: Vector3, palm: Vector3 } {
  const foreArm = points[10]!.clone().sub(points[8]!)
  const { along: thigh, palm } = thighFrame(points[12]!, points[14]!)
  const flat = foreArm.addScaledVector(palm, -foreArm.dot(palm)).normalize()
  const level = flat.lerp(thigh, 0.5).normalize()
  // 大腿表面往膝蓋方向變低：手掌跟著往下傾，手指才貼得到
  const along = level.clone().multiplyScalar(Math.cos(HAND_TILT)).addScaledVector(palm, Math.sin(HAND_TILT))
  return { along, palm: palm.multiplyScalar(Math.cos(HAND_TILT)).addScaledVector(level, -Math.sin(HAND_TILT)) }
}

export function crouchPoints(body: BodyLengths, spec: CrouchSpec): Vector3[] {
  const { hip, lean, stance } = spec
  const up = new Vector3(Math.sin(spec.sway ?? 0), Math.cos(lean), -Math.sin(lean)).normalize()
  const chest = hip.clone().addScaledVector(up, body.torso)
  const points: Vector3[] = []
  // 頭：抬起來看投手，不跟著上身低頭
  const head = chest.clone().add(new Vector3(0, 0.22, -0.07))
  points[0] = head.clone().add(new Vector3(0, -0.01, -0.11))
  for (const [side, sign] of [[0, -1], [1, 1]] as const) {
    points[1 + side] = head.clone().add(new Vector3(sign * 0.035, 0.03, -0.09))
    points[3 + side] = head.clone().add(new Vector3(sign * 0.075, 0.01, 0))
    const joint = hip.clone().add(new Vector3(sign * body.hipHalf, 0, 0))
    const ankle = new Vector3(hip.x + sign * stance.half, stance.height, hip.z - stance.forward)
    // 膝蓋往前、往外張開
    const leg = solveTwoBone(joint, ankle, joint.clone().add(new Vector3(sign * 0.55, 0.25, -1)), body.thigh, body.shin)
    points[11 + side] = joint
    points[13 + side] = leg.elbow
    points[15 + side] = leg.wrist
    const shoulder = chest.clone().add(new Vector3(sign * body.shoulderHalf, 0, 0))
    const rest = thighFrame(joint, leg.elbow)
    // 右手：手腕停在膝蓋後方、大腿上緣，手掌剛好蓋到膝蓋
    const wrist = side === 0 ? spec.mitt : leg.elbow.clone().addScaledVector(rest.along, -0.13).addScaledVector(rest.palm, -0.133).addScaledVector(rest.along.clone().cross(rest.palm), -0.03)
    // 手套那側手肘往外、往下；右手肘收在身側往後，前臂才會和大腿同方向
    const pole = side === 0 ? new Vector3(-0.5, -0.6, 0.1) : new Vector3(0.1, -0.3, 1)
    const arm = solveTwoBone(shoulder, wrist, shoulder.clone().add(pole), body.upperArm, body.foreArm)
    points[5 + side] = shoulder
    points[7 + side] = arm.elbow
    points[9 + side] = arm.wrist
  }
  return points
}

/** 蹲捕：手套伸到本壘板後方的好球帶高度 */
export function catcherSpec(hip: Vector3): CrouchSpec {
  return {
    hip,
    lean: 0.42,
    stance: { half: 0.27, forward: 0.1, height: 0.1 },
    mitt: hip.clone().add(new Vector3(-0.06, 0.2, -0.68)),
  }
}

/** 從鏡頭看過去，這個人會不會和好球帶疊在一起：擋在前面或站在正後方都算（人當成半徑 radius 的球） */
export function overlapsZone(camera: Vector3, zone: Vector3, person: Vector3, radius = 0.85): boolean {
  const line = zone.clone().sub(camera)
  // 不小於 0：在鏡頭背後的不算，但鏡頭拉近到這個人身上時要算
  const t = Math.max(person.clone().sub(camera).dot(line) / Math.max(line.lengthSq(), 1e-8), 0)
  return camera.clone().addScaledVector(line, t).distanceTo(person) < radius
}
