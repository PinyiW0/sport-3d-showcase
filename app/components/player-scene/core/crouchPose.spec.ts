import { Line3, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { catcherSpec, crouchPoints, measureBody, overlapsZone, restingHand } from './crouchPose'

const body = { thigh: 0.42, shin: 0.42, torso: 0.5, upperArm: 0.29, foreArm: 0.25, shoulderHalf: 0.18, hipHalf: 0.11 }
const catcher = crouchPoints(body, catcherSpec(new Vector3(0, 0.4, 1.45)))

describe('捕手的姿勢', () => {
  it('17 個關節齊全，四肢長度與給定的身體一致', () => {
    expect(catcher.filter(Boolean)).toHaveLength(17)
    const measured = measureBody(catcher)!
    for (const key of ['thigh', 'shin', 'torso', 'upperArm', 'foreArm'] as const)
      expect(measured[key]).toBeCloseTo(body[key])
  })

  it('面向投手：左肩在 -X、鼻子朝 -Z、手套伸在身體前方', () => {
    expect(catcher[5]!.x).toBeLessThan(catcher[6]!.x)
    expect(catcher[0]!.z).toBeLessThan(catcher[3]!.z)
    expect(catcher[9]!.z).toBeLessThan(catcher[13]!.z)
  })

  it('右手搭在右大腿上：手腕離大腿中心線 12 到 15 公分（不陷進去也不懸空），掌心朝下', () => {
    const { along, palm } = restingHand(catcher)
    const thigh = new Line3(catcher[12]!, catcher[14]!)
    const wrist = catcher[10]!
    const gap = wrist.distanceTo(thigh.closestPointToPoint(wrist, true, new Vector3()))
    expect(gap).toBeGreaterThan(0.12)
    expect(gap).toBeLessThan(0.15)
    expect(wrist.y).toBeGreaterThan(catcher[14]!.y)
    expect(palm.y).toBeLessThan(0)
    expect(palm.dot(along)).toBeCloseTo(0)
  })

  it('右手腕沒有折到：手掌與前臂的夾角小於 40 度', () => {
    const foreArm = catcher[10]!.clone().sub(catcher[8]!)
    expect(foreArm.angleTo(restingHand(catcher).along) * 180 / Math.PI).toBeLessThan(40)
  })

  it('膝蓋往前且往外，關節都在地面以上', () => {
    expect(catcher[13]!.z).toBeLessThan(catcher[11]!.z)
    expect(catcher[13]!.x).toBeLessThan(catcher[11]!.x)
    expect(Math.min(...catcher.map(p => p.y))).toBeGreaterThan(0.05)
  })
})

describe('有沒有和好球帶疊在一起', () => {
  const zone = new Vector3(0, 0.7, -0.4)
  const person = new Vector3(0, 0.7, 1.45)

  it('鏡頭在正後方或投手後方時疊到，從側面看時不疊', () => {
    expect(overlapsZone(new Vector3(0, 2.2, 5.5), zone, person)).toBe(true)
    expect(overlapsZone(new Vector3(-8, 2.2, 1.5), zone, person)).toBe(false)
    expect(overlapsZone(new Vector3(-2.5, 3.2, -38), zone, person)).toBe(true)
    expect(overlapsZone(new Vector3(-3.4, 1.4, -2.9), zone, person)).toBe(false)
    // 鏡頭拉近到捕手身上，也算疊到
    expect(overlapsZone(new Vector3(0, 1.1, 1.2), zone, person)).toBe(true)
  })
})
