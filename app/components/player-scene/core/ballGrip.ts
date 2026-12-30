/**
 * 握球姿勢：手指一節一節往掌心彎，碰到球面就停；拇指從另一側扣住球。
 * 球的位置先決定（指根前方、離掌心一個半徑），手指再去配合球，所以不會穿進球裡。
 */
import type { Object3D } from 'three'
import { Line3, MathUtils, Quaternion, Vector3 } from 'three'

/** 手指中心線到皮膚的距離：中心線離球心＝球半徑＋這個值時，皮膚剛好貼著球面 */
const FINGER_THICKNESS_M = 0.0085
const THUMB_THICKNESS_M = 0.0105
/** 量每一節時略過靠近上一個關節的這幾成：那裡已經貼著球，算進去的話下一節會直接不彎；最後一節只看指尖 */
const SKIP_NEAR_JOINT = [0.35, 0.35, 0.8] as const
/** 各指節最多彎幾度；沒碰到球的小指會停在這裡 */
const MAX_CURL_DEG = [62, 68, 62] as const
const CURL_STEP_DEG = 1
const THUMB_ROUNDS = 40

const position = (node: Object3D): Vector3 => node.getWorldPosition(new Vector3())

/** 線段離球心最近的距離 */
export function clearance(center: Vector3, from: Vector3, to: Vector3): number {
  return new Line3(from, to).closestPointToPoint(center, true, new Vector3()).distanceTo(center)
}

/** joints：三節指骨加指尖；axes：每節在自己座標裡的彎曲軸。直接改骨頭的角度 */
export function wrapFinger(joints: readonly Object3D[], axes: readonly Vector3[], center: Vector3, radius: number): void {
  axes.forEach((axis, i) => {
    const bone = joints[i]!
    const open = bone.quaternion.clone()
    const touches = (deg: number): boolean => {
      bone.quaternion.copy(open).multiply(new Quaternion().setFromAxisAngle(axis, MathUtils.degToRad(deg)))
      bone.updateWorldMatrix(true, true)
      const end = position(joints[i + 1]!)
      return clearance(center, position(bone).lerp(end, SKIP_NEAR_JOINT[i]!), end) < radius + FINGER_THICKNESS_M
    }
    let deg = 0
    while (deg < MAX_CURL_DEG[i]! && !touches(deg + CURL_STEP_DEG))
      deg += CURL_STEP_DEG
    touches(deg)
  })
}

/** 拇指的指尖放到球面上 contact 方向的那一點，中間的關節留在球外面 */
export function wrapThumb(joints: readonly Object3D[], contact: Vector3, center: Vector3, radius: number): void {
  const reach = radius + THUMB_THICKNESS_M
  const goal = center.clone().addScaledVector(contact, reach)
  const points = joints.map(position)
  const lengths = points.slice(1).map((p, i) => p.distanceTo(points[i]!))
  const base = points[0]!.clone()
  const last = points.length - 1
  const pull = (moving: Vector3, anchor: Vector3, length: number) => moving.sub(anchor).setLength(length).add(anchor)
  for (let round = 0; round < THUMB_ROUNDS; round++) {
    points[last]!.copy(goal)
    for (let i = last - 1; i > 0; i--) {
      pull(points[i]!, points[i + 1]!, lengths[i]!)
      const offset = points[i]!.clone().sub(center)
      if (offset.length() < reach)
        points[i]!.copy(center).add(offset.setLength(reach))
    }
    points[0]!.copy(base)
    for (let i = 1; i <= last; i++)
      pull(points[i]!, points[i - 1]!, lengths[i - 1]!)
  }
  aimChain(joints, points.slice(1))
}

/** 讓每一節骨頭依序指向目標點 */
export function aimChain(joints: readonly Object3D[], goals: readonly Vector3[]): void {
  goals.forEach((goal, i) => {
    const bone = joints[i]
    const next = joints[i + 1]
    if (!bone?.parent || !next)
      return
    bone.updateWorldMatrix(true, true)
    const from = position(bone)
    const turn = new Quaternion().setFromUnitVectors(position(next).sub(from).normalize(), goal.clone().sub(from).normalize())
    const world = turn.multiply(bone.getWorldQuaternion(new Quaternion()))
    bone.quaternion.copy(bone.parent.getWorldQuaternion(new Quaternion()).invert().multiply(world))
    bone.updateWorldMatrix(false, true)
  })
}
