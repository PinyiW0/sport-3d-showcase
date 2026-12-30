import { Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { accelerationPath, measuredPitch, simulatePitch } from './pitchPath'

const release = new Vector3(0.5, 1.8, -16.6)
const contact = new Vector3(-0.2, 0.6, -1.2)

describe('模擬球路', () => {
  it('從出手點出發、到擊球點結束，平均球速等於設定值', () => {
    const path = simulatePitch(release, contact, true, 36)
    expect(path.at(0).distanceTo(release)).toBeLessThan(1e-6)
    expect(path.at(path.durationSec).distanceTo(contact)).toBeLessThan(1e-6)
    expect(path.durationSec).toBeCloseTo(release.distanceTo(contact) / 36)
  })

  it('中段高於兩端連線（會下墜），左投往一壘側彎、右投相反', () => {
    const middle = release.clone().lerp(contact, 0.5)
    const left = simulatePitch(release, contact, true)
    const right = simulatePitch(release, contact, false)
    expect(left.at(left.durationSec / 2).y).toBeGreaterThan(middle.y)
    expect(left.at(left.durationSec / 2).x).toBeLessThan(right.at(right.durationSec / 2).x)
  })

  it('沒被打到的話會沿同一條路徑繼續往前、往下，穿過後方的平面', () => {
    const path = simulatePitch(release, contact, true)
    expect(path.crossZ(contact.z).distanceTo(contact)).toBeLessThan(1e-6)
    const cross = path.crossZ(-0.2)
    expect(cross.z).toBeCloseTo(-0.2)
    expect(cross.y).toBeLessThan(contact.y)
    expect(cross.x).toBeLessThan(contact.x)
  })

  it('有實測來球時，從出手點出發，並以量到的方向與速度到達擊球點', () => {
    const velocity = new Vector3(-1.5, -5.6, 14)
    const path = measuredPitch(release, contact, velocity)
    const end = path.durationSec
    expect(path.at(0).distanceTo(release)).toBeLessThan(1e-6)
    expect(path.at(end).distanceTo(contact)).toBeLessThan(1e-6)
    expect(path.at(end).sub(path.at(end - 1e-4)).divideScalar(1e-4).distanceTo(velocity)).toBeLessThan(1e-2)
    expect(end).toBeCloseTo((contact.z - release.z) / 14)
    // 換了出手點但飛行時間不變：兩頭仍然對得上
    const moved = measuredPitch(new Vector3(0.3, 2, -17), contact, velocity, end)
    expect(moved.durationSec).toBe(end)
    expect(moved.at(end).distanceTo(contact)).toBeLessThan(1e-6)
  })

  it('超出時間範圍時停在兩端', () => {
    const path = accelerationPath(release, contact, 0.4, new Vector3(0, -9.81, 0))
    expect(path.at(-1).distanceTo(release)).toBeLessThan(1e-6)
    expect(path.at(9).distanceTo(contact)).toBeLessThan(1e-6)
  })
})
