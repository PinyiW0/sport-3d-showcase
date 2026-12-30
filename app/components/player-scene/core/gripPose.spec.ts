import { Bone, Group, Quaternion, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { gripBasis, GripPoser, twistShare, wristRelief } from './gripPose'

/** 左臂沿 +X 伸直：上臂 0.3、前臂 0.27 */
function makeArm() {
  const root = new Group()
  const names = ['upperarm_l', 'lowerarm_l', 'hand_l']
  const lengths = [0, 0.3, 0.27]
  let parent: Group | Bone = root
  const bones = names.map((name, i) => {
    const bone = new Bone()
    bone.name = name
    bone.position.set(lengths[i]!, 0, 0)
    parent.add(bone)
    parent = bone
    return bone
  })
  // 肘先彎一點，IK 才知道往哪邊凸
  bones[1]!.rotation.y = -0.4
  root.updateWorldMatrix(true, true)
  return { root, hand: bones[2]! }
}

const grip = { center: new Vector3(0.09, -0.03, 0), axis: new Vector3(0, 0, 1), fingers: new Vector3(1, 0, 0) }

describe('握棒', () => {
  it('手掌中心落在球棒的握點上，食指側朝棒頭（容許斜握）', () => {
    const { root, hand } = makeArm()
    const poser = new GripPoser(root, 'l', grip)
    const point = new Vector3(0.35, 0.05, 0.2)
    const axis = new Vector3(0.2, 1, 0.1).normalize()
    const miss = poser.apply(point, axis, 1)

    expect(miss.length()).toBeLessThan(1e-3)
    expect(hand.localToWorld(grip.center.clone()).distanceTo(point)).toBeLessThan(1e-3)
    const handAxis = grip.axis.clone().applyQuaternion(hand.getWorldQuaternion(new Quaternion()))
    expect(handAxis.angleTo(axis)).toBeLessThan(0.66)
  })

  it('球棒太遠時回傳差距，讓球棒移過來', () => {
    const { root } = makeArm()
    const miss = new GripPoser(root, 'l', grip).apply(new Vector3(2, 0, 0), new Vector3(0, 1, 0), 1)
    expect(miss.length()).toBeGreaterThan(1)
  })

  it('權重為 0 時手臂不動', () => {
    const { root, hand } = makeArm()
    const poser = new GripPoser(root, 'l', grip)
    const before = hand.getWorldPosition(new Vector3())
    poser.apply(new Vector3(0.3, 0.1, 0.2), new Vector3(0, 1, 0), 0)
    expect(hand.getWorldPosition(new Vector3()).distanceTo(before)).toBeCloseTo(0)
  })
})

describe('旋轉計算', () => {
  it('兩個方向平行時沒有基底', () => {
    expect(gripBasis(new Vector3(0, 1, 0), new Vector3(0, -2, 0))).toBeNull()
  })

  it('手腕彎太多才轉回來，而且有上限', () => {
    const foreArm = new Vector3(1, 0, 0)
    const bent = (angle: number) => new Vector3(Math.cos(angle), Math.sin(angle), 0)
    const relieved = (angle: number) => bent(angle).applyQuaternion(wristRelief(bent(angle), foreArm)).angleTo(foreArm)
    expect(relieved(0.2)).toBeCloseTo(0.2)
    expect(relieved(0.8)).toBeCloseTo(0.35)
    expect(relieved(1.5)).toBeCloseTo(0.85)
  })

  it('只取繞軸的扭轉並乘上比例', () => {
    const axis = new Vector3(1, 0, 0)
    const half = twistShare(new Quaternion().setFromAxisAngle(axis, 1), axis, 0.5)
    expect(half.angleTo(new Quaternion().setFromAxisAngle(axis, 0.5))).toBeCloseTo(0)
  })

  it('扭轉跨過 180° 時前臂不會瞬間換邊', () => {
    const axis = new Vector3(0, 1, 0)
    const at = (angle: number) => twistShare(new Quaternion().setFromAxisAngle(axis, angle), axis, 0.85)
    expect(at(Math.PI - 0.01).angleTo(at(Math.PI + 0.01))).toBeLessThan(0.1)
  })
})
