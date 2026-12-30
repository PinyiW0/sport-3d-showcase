/**
 * 腿與腳掌的姿勢：資料只到腳踝，沒有腳尖，單純讓腳掌跟著小腿轉會出現踮腳、腳尖朝後。
 * 這裡在 retarget 之後重新擺腿：
 * - 腳尖方向：膝蓋彎曲時往哪邊凸，腳尖就大致朝哪邊；腿伸直時膝蓋方向不可靠，改看骨盆正面。
 *   整段先算好並做時間平滑，拖曳時間軸時同一時刻結果固定。
 * - 腳踝高度：量測的腳踝點有固定偏差，每隻腳各自以整段的低百分位當作「踩在地上」的高度。
 * - 踩地時腳底貼平地面；腳跟離地時以腳掌前端為支點抬起、腳趾留在地上；整隻腳離地後改為跟著小腿自然下垂。
 */
import type { Object3D } from 'three'
import type { BoneMap } from './poseRetarget'
import type { PoseFrameVec } from './types'
import { Matrix4, Quaternion, Vector3 } from 'three'
import { solveTwoBone } from './gripIk'
import { DEFAULT_BONE_MAP } from './poseRetarget'

export type GroundHeight = (x: number, z: number) => number

const L_HIP = 11
const R_HIP = 12
const LEGS = [
  { hip: 11, knee: 13, ankle: 15, thigh: 'LeftUpLeg', calf: 'LeftLeg', foot: 'LeftFoot', ball: 'ball_l' },
  { hip: 12, knee: 14, ankle: 16, thigh: 'RightUpLeg', calf: 'RightLeg', foot: 'RightFoot', ball: 'ball_r' },
] as const

/** 骨盆正面的權重（公尺）：膝蓋凸出量比這個值大時，以膝蓋方向為主 */
const PELVIS_WEIGHT_M = 0.06
/** 腳尖最多偏離骨盆正面的角度 */
const MAX_TOE_YAW_RAD = Math.PI * 0.42
/** 腳尖方向的平滑時間（前後各取這麼長） */
const SMOOTH_HALF_MS = 70
/** 踩地高度取整段的第幾百分位；高出不到這個距離都算踩在地上 */
const GROUND_PERCENTILE = 0.2
const PLANT_TOLERANCE_M = 0.02
/** 抬高多少開始視為整隻腳離地、多少完全離地 */
const AIR_START_M = 0.07
const AIR_FULL_M = 0.17
/** 離地時腳尖比「與小腿垂直」再往下壓的角度 */
const AIR_POINT_RAD = 0.4

export interface FootTrack {
  timesMs: number[]
  /** 左、右腳每一幀的腳尖方向（繞 y 軸的角度，已展開不跳 2π；0 為 +Z） */
  yaw: [number[], number[]]
  /** 左、右腳踩在地上時，腳踝資料點離地的高度 */
  plantedHeight: [number, number]
}

function smoothstep(value: number, from: number, to: number): number {
  const t = Math.min(Math.max((value - from) / (to - from), 0), 1)
  return t * t * (3 - 2 * t)
}

/** 角度差，落在 -π 到 π */
function wrapAngle(angle: number): number {
  return Math.atan2(Math.sin(angle), Math.cos(angle))
}

/** 單幀的腳尖方向；髖、膝、踝缺任一點時回傳 null */
export function toeYaw(points: ReadonlyArray<Vector3 | null>, side: 0 | 1): number | null {
  const lHip = points[L_HIP]
  const rHip = points[R_HIP]
  const leg = LEGS[side]
  const hip = points[leg.hip]
  const knee = points[leg.knee]
  const ankle = points[leg.ankle]
  if (!lHip || !rHip || !hip || !knee || !ankle)
    return null
  // 骨盆正面 = 上 × (右髖 − 左髖)
  const across = rHip.clone().sub(lHip).setY(0)
  if (across.lengthSq() < 1e-8)
    return null
  const front = new Vector3(0, 1, 0).cross(across).normalize()
  const pelvisYaw = Math.atan2(front.x, front.z)
  // 膝蓋偏離「髖—踝連線」的水平分量
  const axis = ankle.clone().sub(hip)
  const bend = knee.clone().sub(hip)
  bend.addScaledVector(axis, -bend.dot(axis) / Math.max(axis.lengthSq(), 1e-8)).setY(0)
  const dir = front.multiplyScalar(PELVIS_WEIGHT_M).add(bend)
  if (dir.lengthSq() < 1e-8)
    return pelvisYaw
  const offset = wrapAngle(Math.atan2(dir.x, dir.z) - pelvisYaw)
  return pelvisYaw + Math.min(Math.max(offset, -MAX_TOE_YAW_RAD), MAX_TOE_YAW_RAD)
}

export function buildFootTrack(frames: readonly PoseFrameVec[], groundAt: GroundHeight): FootTrack {
  const timesMs = frames.map(f => f.timestampMs)
  const perSide = ([0, 1] as const).map((side) => {
    // 展開角度並補上缺值，再做移動平均
    let last = 0
    let started = false
    const raw = frames.map((f) => {
      const yaw = toeYaw(f.points, side)
      if (yaw != null) {
        last = started ? last + wrapAngle(yaw - last) : yaw
        started = true
      }
      return last
    })
    const yaw = raw.map((_, i) => {
      let sum = 0
      let count = 0
      for (let j = i; j >= 0 && timesMs[i]! - timesMs[j]! <= SMOOTH_HALF_MS; j--, count++)
        sum += raw[j]!
      for (let j = i + 1; j < raw.length && timesMs[j]! - timesMs[i]! <= SMOOTH_HALF_MS; j++, count++)
        sum += raw[j]!
      return sum / count
    })
    const heights = frames
      .map(f => f.points[LEGS[side].ankle])
      .filter((p): p is Vector3 => p != null)
      .map(p => p.y - groundAt(p.x, p.z))
      .sort((a, b) => a - b)
    return { yaw, planted: heights[Math.floor(heights.length * GROUND_PERCENTILE)] ?? 0 }
  })
  return {
    timesMs,
    yaw: [perSide[0]!.yaw, perSide[1]!.yaw],
    plantedHeight: [perSide[0]!.planted, perSide[1]!.planted],
  }
}

/** 某一時刻的腳尖角度（線性內插，範圍外取首尾） */
export function sampleToeYaw(track: FootTrack, side: 0 | 1, tMs: number): number {
  const { timesMs } = track
  const yaw = track.yaw[side]
  let lo = 0
  let hi = timesMs.length - 1
  if (hi < 0)
    return 0
  while (lo < hi) {
    const m = (lo + hi + 1) >> 1
    if (timesMs[m]! <= tMs)
      lo = m
    else
      hi = m - 1
  }
  const next = Math.min(lo + 1, timesMs.length - 1)
  const span = timesMs[next]! - timesMs[lo]!
  const t = span > 0 ? Math.min(Math.max((tMs - timesMs[lo]!) / span, 0), 1) : 0
  return yaw[lo]! + (yaw[next]! - yaw[lo]!) * t
}

/**
 * 腳跟抬高 lift 時，以腳掌前端為支點要轉的角度。
 * back、up：站平時腳踝在腳掌前端後方、上方多遠。
 */
export function heelPitch(lift: number, back: number, up: number): number {
  const reach = Math.hypot(back, up)
  return Math.asin(Math.min((up + Math.max(lift, 0)) / reach, 1)) - Math.asin(up / reach)
}

/** y 軸沿 up、z 軸朝 forward 的旋轉（forward 先去掉與 up 平行的分量） */
function basis(up: Vector3, forward: Vector3): Quaternion {
  const y = up.clone().normalize()
  const x = new Vector3().crossVectors(y, forward).normalize()
  const z = new Vector3().crossVectors(x, y)
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, y, z))
}

interface Leg {
  thigh: Object3D
  calf: Object3D
  foot: Object3D
  ball: Object3D | null
  upper: number
  lower: number
  /** 站平時腳踝離地、腳踝在腳掌前端後方與上方的距離（世界尺度） */
  ankleHeight: number
  ballBack: number
  ballUp: number
  /** 各骨頭 rest 世界旋轉，已乘上 rest 基底的逆：目標基底 × 這個值 = 目標世界旋轉 */
  rest: { thigh: Quaternion, calf: Quaternion, foot: Quaternion, ball: Quaternion }
}

export class LegPoser {
  private legs: Leg[]

  /** root 需已校正骨長、容器已縮放、仍在 rest pose，且腳底在 y = 0 */
  constructor(root: Object3D, boneMap: BoneMap = DEFAULT_BONE_MAP) {
    root.updateWorldMatrix(true, true)
    const position = (node: Object3D): Vector3 => node.getWorldPosition(new Vector3())
    const find = (name: string): Object3D => {
      const bone = root.getObjectByName(name)
      if (!bone)
        throw new Error(`模型缺少骨骼:${name}`)
      return bone
    }
    this.legs = LEGS.map((names) => {
      const thigh = find(boneMap[names.thigh])
      const calf = find(boneMap[names.calf])
      const foot = find(boneMap[names.foot])
      const ball = root.getObjectByName(names.ball) ?? null
      const [hipPos, kneePos, anklePos] = [position(thigh), position(calf), position(foot)]
      const ballPos = ball ? position(ball) : anklePos.clone().add(new Vector3(0, -0.07, 0.14))
      const forward = ballPos.clone().sub(anklePos).setY(0).normalize()
      const up = new Vector3(0, 1, 0)
      const relative = (bone: Object3D, restBasis: Quaternion): Quaternion =>
        restBasis.invert().multiply(bone.getWorldQuaternion(new Quaternion()))
      return {
        thigh,
        calf,
        foot,
        ball,
        upper: hipPos.distanceTo(kneePos),
        lower: kneePos.distanceTo(anklePos),
        ankleHeight: 0,
        ballBack: Math.hypot(ballPos.x - anklePos.x, ballPos.z - anklePos.z),
        ballUp: Math.max(anklePos.y - ballPos.y, 0.01),
        rest: {
          thigh: relative(thigh, basis(hipPos.clone().sub(kneePos), forward)),
          calf: relative(calf, basis(kneePos.clone().sub(anklePos), forward)),
          foot: relative(foot, basis(up, forward)),
          ball: relative(ball ?? foot, basis(up, forward)),
        },
      }
    })
  }

  /** 腳踝骨離鞋底的高度（世界尺度），由呼叫端量好傳入 */
  setAnkleHeight(height: number): void {
    for (const leg of this.legs)
      leg.ankleHeight = height
  }

  /** 每幀在 retarget 之後呼叫 */
  apply(points: ReadonlyArray<Vector3 | null>, track: FootTrack, tMs: number, groundAt: GroundHeight): void {
    for (const side of [0, 1] as const) {
      const leg = this.legs[side]!
      const knee = points[LEGS[side].knee]
      const ankle = points[LEGS[side].ankle]
      if (!knee || !ankle)
        continue
      const yaw = sampleToeYaw(track, side, tMs)
      const toe = new Vector3(Math.sin(yaw), 0, Math.cos(yaw))
      const ground = groundAt(ankle.x, ankle.z)
      const lift = Math.max(ankle.y - ground - track.plantedHeight[side] - PLANT_TOLERANCE_M, 0)

      // 腿：腳踝放到「地面＋鞋底高＋抬高量」，膝蓋朝資料的方向彎
      const hipPos = leg.thigh.getWorldPosition(new Vector3())
      const target = new Vector3(ankle.x, ground + leg.ankleHeight + lift, ankle.z)
      const pole = knee.clone().addScaledVector(toe, 0.04)
      const { elbow: kneePos, wrist: anklePos } = solveTwoBone(hipPos, target, pole, leg.upper, leg.lower)
      const reach = anklePos.clone().sub(hipPos).normalize()
      const front = pole.sub(hipPos)
      front.addScaledVector(reach, -front.dot(reach))
      this.setWorld(leg.thigh, basis(hipPos.clone().sub(kneePos), front).multiply(leg.rest.thigh))
      this.setWorld(leg.calf, basis(kneePos.clone().sub(anklePos), front).multiply(leg.rest.calf))

      // 腳掌踩地：貼著地面的坡度，腳跟抬高時繞左右軸往前傾
      const d = 0.05
      const normal = new Vector3(
        (groundAt(ankle.x - d, ankle.z) - groundAt(ankle.x + d, ankle.z)) / (2 * d),
        1,
        (groundAt(ankle.x, ankle.z - d) - groundAt(ankle.x, ankle.z + d)) / (2 * d),
      ).normalize()
      const flat = basis(normal, toe)
      const pitch = heelPitch(lift, leg.ballBack, leg.ballUp)
      const planted = flat.clone().multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), pitch))

      // 腳掌離地：與小腿垂直再往下壓一點
      const shin = kneePos.clone().sub(anklePos).normalize()
      const air = basis(shin, toe).multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), AIR_POINT_RAD))
      const airWeight = smoothstep(lift, AIR_START_M, AIR_FULL_M)
      const foot = planted.slerp(air, airWeight)
      this.setWorld(leg.foot, foot.clone().multiply(leg.rest.foot))
      if (leg.ball)
        this.setWorld(leg.ball, flat.slerp(foot, airWeight).multiply(leg.rest.ball))
    }
  }

  private setWorld(bone: Object3D, world: Quaternion): void {
    const parent = bone.parent!.getWorldQuaternion(new Quaternion())
    bone.quaternion.copy(parent.invert().multiply(world))
  }
}
