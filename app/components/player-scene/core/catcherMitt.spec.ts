import { Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { mittWrist, planMitt } from './catcherMitt'
import { simulatePitch } from './pitchPath'

const path = simulatePitch(new Vector3(0.5, 1.8, -17), new Vector3(-0.2, 0.6, -0.4), true)
const ready = new Vector3(-0.06, 0.6, 0.77)
const pocket = new Vector3(0, 0.13, -0.05)
const plan = planMitt(path, 2, ready, pocket)

describe('捕手手套跟著來球', () => {
  it('出手前停在準備位置', () => {
    expect(mittWrist(plan, 0).distanceTo(ready)).toBeCloseTo(0)
    expect(mittWrist(plan, 2).distanceTo(ready)).toBeCloseTo(0)
  })

  it('球抵達時，手套中心在球路的延長線上', () => {
    expect(plan.arriveSec).toBeGreaterThan(2 + path.durationSec)
    const mitt = mittWrist(plan, plan.arriveSec).add(pocket)
    const end = path.at(path.durationSec)
    const direction = end.clone().sub(path.at(path.durationSec - 0.01)).normalize()
    const offLine = mitt.sub(end).cross(direction).length()
    expect(offLine).toBeLessThan(0.01)
  })

  it('接完之後回到準備位置', () => {
    expect(mittWrist(plan, plan.arriveSec + 3).distanceTo(ready)).toBeCloseTo(0)
  })

  it('球偏得太遠時，手套只移動到手臂伸得到的範圍', () => {
    const wild = simulatePitch(new Vector3(0.5, 1.8, -17), new Vector3(-1.5, 2, -0.4), true)
    const far = planMitt(wild, 2, ready, pocket)
    expect(far.target.distanceTo(ready)).toBeLessThanOrEqual(0.3501)
  })
})
