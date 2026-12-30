/**
 * 握棒：retarget 之後，把手掌（不是手腕）放到球棒上。
 *
 * - 手的方向：握拳時四指圍出的圓心連線（見 handPose.ts 的 HandGrip）對準球棒，食指側朝棒頭；
 *   剩下「繞著球棒轉」的自由度，用事先平滑好的角度（gripRoll.ts），沒給時選手指最接近前臂方向的角度；
 *   仍彎太多時讓球棒斜穿手掌。
 * - 手的位置：圍出的圓心落在球棒軸線上，反推手腕，再用兩骨 IK 擺上臂與前臂。
 *   手的方向又取決於前臂方向，所以來回算幾次。
 * - 前臂分擔一部分扭轉，手腕處的袖子才不會擰成一團。
 */
import type { Object3D } from 'three'
import type { HandGrip } from './handPose'
import { MathUtils, Matrix4, Quaternion, Vector3 } from 'three'
import { solveTwoBone } from './gripIk'
import { DEFAULT_BONE_MAP } from './poseRetarget'

const ITERATIONS = 6
/** 前臂分擔手腕扭轉的比例：真人的手腕幾乎不能扭轉，都靠前臂 */
const FOREARM_TWIST_SHARE = 0.85
/** 手腕彎超過這個角度時，改讓球棒斜穿過手掌（真人也是斜握），最多斜這麼多 */
const WRIST_BEND_LIMIT_RAD = 0.35
const GRIP_TILT_MAX_RAD = 0.65

/** x 軸沿 axis、y 軸盡量朝 toward 的旋轉；兩者平行時回傳 null */
export function gripBasis(axis: Vector3, toward: Vector3): Quaternion | null {
  const x = axis.clone().normalize()
  const y = toward.clone().addScaledVector(x, -toward.dot(x))
  if (y.lengthSq() < 1e-8)
    return null
  y.normalize()
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, y, new Vector3().crossVectors(x, y)))
}

/** 手指方向離前臂方向太遠時，把手往前臂方向轉回來的旋轉 */
export function wristRelief(fingers: Vector3, foreArm: Vector3): Quaternion {
  const excess = Math.min(fingers.angleTo(foreArm) - WRIST_BEND_LIMIT_RAD, GRIP_TILT_MAX_RAD)
  const hinge = new Vector3().crossVectors(fingers, foreArm)
  if (excess <= 0 || hinge.lengthSq() < 1e-8)
    return new Quaternion()
  return new Quaternion().setFromAxisAngle(hinge.normalize(), excess)
}

/** 取出旋轉 q 中「繞 axis 轉」的部分，再乘上比例；接近 180° 時比例漸增到 1，正負 180° 才會接得起來、不會瞬間換邊 */
export function twistShare(q: Quaternion, axis: Vector3, share: number): Quaternion {
  const along = q.x * axis.x + q.y * axis.y + q.z * axis.z
  let angle = 2 * Math.atan2(along, q.w)
  angle = Math.atan2(Math.sin(angle), Math.cos(angle))
  const nearHalfTurn = MathUtils.smoothstep(Math.abs(angle), Math.PI / 2, Math.PI)
  return new Quaternion().setFromAxisAngle(axis, angle * (share + (1 - share) * nearHalfTurn))
}

/** 事先平滑好的方向（gripRoll.ts）：手指朝哪、手肘往哪邊彎 */
export interface GripGuide {
  fingers: Vector3
  elbow: Vector3
}

export class GripPoser {
  private upperArm: Object3D
  private foreArm: Object3D
  private hand: Object3D
  private grip: HandGrip
  private gripBasisInv: Quaternion
  /** rest 時手相對前臂的旋轉 */
  private restRelative: Quaternion
  /** 上一次 apply 用到的方向（世界座標、單位向量）：前臂、肩到握點、肩到手肘 */
  readonly foreArmDir = new Vector3()
  readonly reachDir = new Vector3(0, -1, 0)
  readonly elbowDir = new Vector3()

  /** root 需在 rest pose */
  constructor(root: Object3D, side: 'l' | 'r', grip: HandGrip) {
    root.updateWorldMatrix(true, true)
    const names = side === 'l'
      ? [DEFAULT_BONE_MAP.LeftArm, DEFAULT_BONE_MAP.LeftForeArm, DEFAULT_BONE_MAP.LeftHand]
      : [DEFAULT_BONE_MAP.RightArm, DEFAULT_BONE_MAP.RightForeArm, DEFAULT_BONE_MAP.RightHand]
    const [upperArm, foreArm, hand] = names.map((name) => {
      const bone = root.getObjectByName(name)
      if (!bone)
        throw new Error(`模型缺少骨骼:${name}`)
      return bone
    })
    this.upperArm = upperArm!
    this.foreArm = foreArm!
    this.hand = hand!
    this.grip = grip
    this.gripBasisInv = gripBasis(grip.axis, grip.fingers)!.invert()
    this.restRelative = this.foreArm.getWorldQuaternion(new Quaternion()).invert().multiply(this.hand.getWorldQuaternion(new Quaternion()))
  }

  /**
   * 握住球棒上的 point（axis 為握把往棒頭的單位向量）。weight 為 0 時維持原姿勢。
   * guide：手指與手肘的方向；沒給就照當下的前臂與手肘。
   * 回傳手掌實際到達的位置與 point 的差（手臂不夠長時不為 0）。
   */
  apply(point: Vector3, axis: Vector3, weight: number, guide?: GripGuide): Vector3 {
    const miss = new Vector3()
    if (weight <= 0)
      return miss
    const bones = [this.upperArm, this.foreArm, this.hand]
    const before = bones.map(b => b.quaternion.clone())
    const shoulder = this.upperArm.getWorldPosition(new Vector3())
    const pole = this.foreArm.getWorldPosition(new Vector3())
    let wrist = this.hand.getWorldPosition(new Vector3())
    const upper = shoulder.distanceTo(pole)
    const lower = pole.distanceTo(wrist)
    this.reachDir.copy(point).sub(shoulder).normalize()
    this.elbowDir.copy(pole).sub(shoulder).normalize()
    if (guide)
      pole.copy(shoulder).add(guide.elbow)
    const scale = this.hand.getWorldScale(new Vector3()).x

    let elbow = this.foreArm.getWorldPosition(new Vector3())
    let handQuat = this.hand.getWorldQuaternion(new Quaternion())
    const offset = new Vector3()
    for (let i = 0; i < ITERATIONS; i++) {
      const foreArm = wrist.clone().sub(elbow).normalize()
      const target = gripBasis(axis, guide?.fingers ?? foreArm)
      if (target) {
        handQuat = target.multiply(this.gripBasisInv)
        handQuat.premultiply(wristRelief(this.grip.fingers.clone().applyQuaternion(handQuat), foreArm))
      }
      offset.copy(this.grip.center).multiplyScalar(scale).applyQuaternion(handQuat)
      const solved = solveTwoBone(shoulder, point.clone().sub(offset), pole, upper, lower)
      elbow = solved.elbow
      wrist = solved.wrist
    }

    this.foreArmDir.copy(wrist).sub(elbow).normalize()
    this.aim(this.upperArm, this.foreArm, elbow)
    this.aim(this.foreArm, this.hand, wrist)
    const foreQuat = this.foreArm.getWorldQuaternion(new Quaternion())
    const wanted = handQuat.clone().multiply(this.restRelative.clone().invert())
    const twist = twistShare(wanted.multiply(foreQuat.clone().invert()), wrist.clone().sub(elbow).normalize(), FOREARM_TWIST_SHARE)
    this.setWorld(this.foreArm, twist.multiply(foreQuat))
    this.setWorld(this.hand, handQuat)
    bones.forEach((bone, i) => bone.quaternion.copy(before[i]!.slerp(bone.quaternion, weight)))
    return miss.copy(wrist).add(offset).sub(point)
  }

  private aim(bone: Object3D, child: Object3D, to: Vector3): void {
    const from = bone.getWorldPosition(new Vector3())
    const current = child.getWorldPosition(new Vector3()).sub(from).normalize()
    const delta = new Quaternion().setFromUnitVectors(current, to.clone().sub(from).normalize())
    this.setWorld(bone, delta.multiply(bone.getWorldQuaternion(new Quaternion())))
  }

  private setWorld(bone: Object3D, world: Quaternion): void {
    bone.quaternion.copy(bone.parent!.getWorldQuaternion(new Quaternion()).invert().multiply(world))
  }
}
