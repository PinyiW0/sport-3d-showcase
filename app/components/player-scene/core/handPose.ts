/**
 * 握拳姿勢：資料只有手腕位置，沒有手指，模型手指預設是張開的（T 字站姿），這裡讓雙手握拳。
 *
 * 彎曲方向不用猜，由 rest pose 的幾何算出：
 * - 手指骨方向 d：該指節到下一節（_03 用上一節到自己）的方向
 * - 手掌法線 n：由 hand、index_01、pinky_01 三點的外積求得（只決定「垂直手掌平面」的軸向）
 * - 掌心朝哪一側：法線有兩個正負號，T 字站姿掌心朝下，取 y 分量為負的那個
 *   （這是對 player.glb 站姿的假設，換模型時要重新用截圖確認）
 * - 彎曲軸 = d × p（p 為朝掌心的方向）：繞這根軸正向轉，指骨方向 d 會轉向 p
 *
 * 每根骨頭在 rest pose 時就把世界軸換算到骨頭自己的 local 座標，存成 local 四元數的目標值；
 * 手指骨不被 retarget 驅動，每幀在 retarget 之後套上即可（親骨 hand 隨前臂移動，手指跟著走）。
 */
import type { Object3D } from 'three'
import { MathUtils, Quaternion, Vector3 } from 'three'
import { aimChain, wrapFinger, wrapThumb } from './ballGrip'

/** 四指三節的彎曲角度（度）：剛好繞住球棒握把 */
const FINGER_CURL_DEG = [72, 82, 55] as const
const FINGERS = ['index', 'middle', 'ring', 'pinky'] as const

/** 握拳時手掌圍出的圓柱，用手骨的 local 座標表示；球棒要穿過這裡 */
export interface HandGrip {
  center: Vector3
  /** 小指側 → 食指側 */
  axis: Vector3
  /** 手腕 → 中指根部 */
  fingers: Vector3
}

interface CurlTarget {
  bone: Object3D
  /** 手指張開（T 字站姿）與握拳後的 local 四元數 */
  open: Quaternion
  fist: Quaternion
  /** 四指的彎曲軸（local）；拇指沒有 */
  axis?: Vector3
  /** 握著棒球時的 local 四元數，有呼叫 fitBall 才有 */
  ball?: Quaternion
}

/** 球心相對於食指與中指根部的位置：往指尖多少、離掌心（球面以外再留多少）。球太靠近指尖的話，前兩節會打直、指尖翹起來 */
const BALL_FORWARD_M = 0.01
const BALL_OFF_PALM_M = 0.015
/** 拇指壓在球的哪一側：食指側、手腕側、掌心外側的比例 */
const THUMB_CONTACT = { axis: 0.5, fingers: -0.55, palm: 0.67 } as const

function worldPosition(node: Object3D): Vector3 {
  return node.getWorldPosition(new Vector3())
}

function root(node: Object3D): Object3D {
  return node.parent ? root(node.parent) : node
}

/** 已握拳的手：每根手指的關節圍成一圈，取圈的中心；小指到食指的中心連線就是握把方向 */
function measureGrip(byName: Map<string, Object3D>, side: 'l' | 'r', hand: Object3D): HandGrip | null {
  const centers = FINGERS.map((name) => {
    const joints = [1, 2, 3].map(i => byName.get(`${name}_0${i}_${side}`))
    const tip = byName.get(`${name}_04_leaf_${side}`) ?? joints[2]?.children[0]
    const points = [...joints, tip].filter((b): b is Object3D => b != null).map(b => hand.worldToLocal(worldPosition(b)))
    return points.length < 3 ? null : points.reduce((sum, p) => sum.add(p), new Vector3()).divideScalar(points.length)
  })
  const [index, middle, ring, pinky] = centers
  const knuckle = byName.get(`middle_01_${side}`)
  if (!index || !middle || !ring || !pinky || !knuckle)
    return null
  return {
    center: index.clone().add(middle).add(ring).add(pinky).multiplyScalar(0.25),
    axis: index.clone().sub(pinky).normalize(),
    fingers: hand.worldToLocal(worldPosition(knuckle)).normalize(),
  }
}

export class FistPose {
  private targets: CurlTarget[] = []
  readonly grips: Partial<Record<'l' | 'r', HandGrip>> = {}
  /** 握球時球心在手骨座標裡的位置 */
  readonly ballCenters: Partial<Record<'l' | 'r', Vector3>> = {}
  private palms: Partial<Record<'l' | 'r', Vector3>> = {}
  private joints = new Map<string, Object3D>()

  /** root 需已完成骨長校正、仍在 rest pose（尚未套任何 retarget）。找不到的指骨直接略過；sides 只列要握拳的手（戴手套的手不握） */
  constructor(root: Object3D, sides: ReadonlyArray<'l' | 'r'> = ['l', 'r']) {
    root.updateWorldMatrix(true, true)
    const byName = new Map<string, Object3D>()
    root.traverse((node) => {
      if (!byName.has(node.name))
        byName.set(node.name, node)
    })
    this.joints = byName
    for (const side of sides) {
      const hand = byName.get(`hand_${side}`)
      const indexRoot = byName.get(`index_01_${side}`)
      const pinkyRoot = byName.get(`pinky_01_${side}`)
      if (!hand || !indexRoot || !pinkyRoot)
        continue
      this.collect(byName, side, hand, indexRoot, pinkyRoot)
    }
  }

  private collect(byName: Map<string, Object3D>, side: 'l' | 'r', hand: Object3D, indexRoot: Object3D, pinkyRoot: Object3D): void {
    const handPos = worldPosition(hand)
    const normal = worldPosition(indexRoot).sub(handPos).cross(worldPosition(pinkyRoot).sub(handPos)).normalize()
    // 掌心朝下（T 字站姿）：取朝下的那個法線
    const palm = normal.y <= 0 ? normal : normal.clone().negate()

    const palmLocal = palm.clone().applyQuaternion(hand.getWorldQuaternion(new Quaternion()).invert())
    for (const name of FINGERS) {
      const bones = [1, 2, 3].map(i => byName.get(`${name}_0${i}_${side}`))
      // 先把三節的 rest 世界資料都量好，再統一改（改了親骨，子骨的世界位置就變了）
      const rest = bones.map((bone, i) => {
        if (!bone)
          return null
        const next = bones[i + 1]
        const from = i === 2 ? bones[1] : bone
        const to = i === 2 ? bone : next
        if (!from || !to)
          return null
        const dir = worldPosition(to).sub(worldPosition(from))
        if (dir.lengthSq() === 0)
          return null
        dir.normalize()
        // 掌心方向去掉與指骨平行的分量，確保軸與指骨垂直
        const towardPalm = palm.clone().addScaledVector(dir, -palm.dot(dir)).normalize()
        return {
          axisWorld: dir.cross(towardPalm).normalize(),
          worldQuat: bone.getWorldQuaternion(new Quaternion()),
        }
      })
      bones.forEach((bone, i) => {
        const info = rest[i]
        if (!bone || !info)
          return
        // 世界軸換到骨頭自己的座標：以 rest 時的世界旋轉的逆旋轉
        const axisLocal = info.axisWorld.clone().applyQuaternion(info.worldQuat.clone().invert())
        const delta = new Quaternion().setFromAxisAngle(axisLocal, MathUtils.degToRad(FINGER_CURL_DEG[i]!))
        this.targets.push({ bone, open: bone.quaternion.clone(), fist: bone.quaternion.clone().multiply(delta), axis: axisLocal })
      })
    }
    this.apply()
    root(hand).updateWorldMatrix(true, true)
    const grip = measureGrip(byName, side, hand)
    if (!grip)
      return
    this.grips[side] = grip
    this.palms[side] = palmLocal
    this.closeThumb(byName, side, hand, grip, palmLocal)
  }

  /** 拇指從手腕側繞過球棒，壓在食指與中指外面 */
  private closeThumb(byName: Map<string, Object3D>, side: 'l' | 'r', hand: Object3D, grip: HandGrip, palm: Vector3): void {
    const at = (axis: number, fingers: number, out: number): Vector3 => hand.localToWorld(
      grip.center.clone().addScaledVector(grip.axis, axis).addScaledVector(grip.fingers, fingers).addScaledVector(palm, out),
    )
    const goals = [at(0.05, -0.036, 0.006), at(0.047, -0.022, 0.034), at(0.03, 0.006, 0.04)]
    const names = [`thumb_01_${side}`, `thumb_02_${side}`, `thumb_03_${side}`, `thumb_04_leaf_${side}`]
    const joints = names.flatMap(name => byName.get(name) ?? [])
    const open = joints.map(bone => bone.quaternion.clone())
    aimChain(joints, goals)
    joints.slice(0, 3).forEach((bone, i) => this.targets.push({ bone, open: open[i]!, fist: bone.quaternion.clone() }))
  }

  /** 算出握著半徑 radius 的球時手指的角度；要在建構之後、套任何 retarget 之前呼叫 */
  fitBall(side: 'l' | 'r', radius: number): void {
    const hand = this.joints.get(`hand_${side}`)
    const grip = this.grips[side]
    const palm = this.palms[side]
    const chain = (name: string): Object3D[] => [`${name}_01_${side}`, `${name}_02_${side}`, `${name}_03_${side}`, `${name}_04_leaf_${side}`]
      .flatMap(n => this.joints.get(n) ?? [])
    const [index, middle, thumb] = [chain('index'), chain('middle'), chain('thumb')]
    if (!hand || !grip || !palm || index.length < 4 || middle.length < 4 || thumb.length < 4)
      return
    this.apply(0, 0, side)
    root(hand).updateWorldMatrix(true, true)
    const turn = hand.getWorldQuaternion(new Quaternion())
    const direction = (v: Vector3) => v.clone().applyQuaternion(turn).normalize()
    const out = direction(palm)
    const forward = direction(grip.fingers)
    const center = worldPosition(index[0]!).lerp(worldPosition(middle[0]!), 0.5).addScaledVector(forward, BALL_FORWARD_M).addScaledVector(out, radius + BALL_OFF_PALM_M)
    this.ballCenters[side] = hand.worldToLocal(center.clone())
    for (const name of FINGERS) {
      const joints = chain(name)
      const axes = joints.slice(0, 3).flatMap(bone => this.targets.find(t => t.bone === bone)?.axis ?? [])
      if (joints.length === 4 && axes.length === 3)
        wrapFinger(joints, axes, center, radius)
    }
    const contact = direction(grip.axis).multiplyScalar(THUMB_CONTACT.axis).addScaledVector(forward, THUMB_CONTACT.fingers).addScaledVector(out, THUMB_CONTACT.palm).normalize()
    wrapThumb(thumb, contact, center, radius)
    for (const target of this.targets) {
      if (target.bone.name.endsWith(`_${side}`))
        target.ball = target.bone.quaternion.clone()
    }
    this.apply(1, 1, side)
  }

  /** 握著球；released 由 0 到 1 時放開，變成彎 relaxed 成的自然手勢 */
  holdBall(side: 'l' | 'r', released: number, relaxed: number): void {
    this.apply(relaxed, relaxed, side)
    for (const { bone, ball } of this.targets) {
      if (ball && bone.name.endsWith(`_${side}`))
        bone.quaternion.slerp(ball, 1 - released)
    }
  }

  /** 每幀在 retarget 之後呼叫；0 是張開、1 是握拳，四指與拇指分開給；side 不給就兩手都套 */
  apply(fingers = 1, thumb = fingers, side?: 'l' | 'r'): void {
    for (const { bone, open, fist } of this.targets) {
      if (!side || bone.name.endsWith(`_${side}`))
        bone.quaternion.slerpQuaternions(open, fist, bone.name.startsWith('thumb') ? thumb : fingers)
    }
  }
}
