import { Object3D, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { clearance, wrapFinger, wrapThumb } from './ballGrip'

const RADIUS = 0.037

/** 沿 +Y 伸直的一根手指，掌心朝 +Z */
function straightFinger(lengths: number[], base = new Vector3()): Object3D[] {
  const joints = [0, ...lengths].map((length) => {
    const joint = new Object3D()
    joint.position.y = length
    return joint
  })
  joints[0]!.position.copy(base)
  joints.slice(1).forEach((joint, i) => joints[i]!.add(joint))
  joints[0]!.updateWorldMatrix(true, true)
  return joints
}

function segmentGaps(joints: Object3D[], center: Vector3): number[] {
  const points = joints.map(j => j.getWorldPosition(new Vector3()))
  return points.slice(1).map((p, i) => clearance(center, points[i]!, p) - RADIUS)
}

describe('握球手勢', () => {
  const center = new Vector3(0, 0.034, 0.045)
  const axes = [0, 1, 2].map(() => new Vector3(1, 0, 0))

  it('手指每一節都貼著球，而且不穿進球裡', () => {
    const joints = straightFinger([0.045, 0.028, 0.025])
    wrapFinger(joints, axes, center, RADIUS)
    const gaps = segmentGaps(joints, center)
    expect(Math.min(...gaps)).toBeGreaterThan(0.004)
    expect(Math.max(...gaps)).toBeLessThan(0.014)
  })

  it('碰不到球的手指彎到上限就停', () => {
    const joints = straightFinger([0.04, 0.025, 0.02], new Vector3(0.2, 0, 0))
    wrapFinger(joints, axes, center, RADIUS)
    expect(joints[0]!.rotation.x).toBeGreaterThan(0.9)
    expect(joints[0]!.rotation.x).toBeLessThan(1.2)
  })

  it('拇指指尖停在球面上，指節長度不變', () => {
    const joints = straightFinger([0.045, 0.035, 0.03], new Vector3(0.03, -0.06, 0.01))
    wrapThumb(joints, new Vector3(0.4, -0.6, 0.6).normalize(), center, RADIUS)
    const tip = joints[3]!.getWorldPosition(new Vector3())
    expect(Math.abs(tip.distanceTo(center) - RADIUS - 0.0105)).toBeLessThan(0.002)
    expect(Math.min(...segmentGaps(joints, center))).toBeGreaterThan(0)
    expect(joints.slice(1).map(j => j.position.length())).toEqual([0.045, 0.035, 0.03])
  })
})
