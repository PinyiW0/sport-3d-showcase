import { Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { followPose } from './followCamera'

const behindHome = { position: new Vector3(0, 2.2, 5.5), target: new Vector3(0, 1.2, -9), fov: 40 }
const fromOutfield = { position: new Vector3(-2.5, 3.2, -38), target: new Vector3(0, 1, 0), fov: 17 }
const landing = new Vector3(2, 0, -56)
const ball = new Vector3(1, 8, -28)

describe('跟球鏡頭', () => {
  it('擊球瞬間還在原本視角，之後移到球的後上方並看著球', () => {
    const start = followPose({ home: behindHome, ball, landing, inPlay: true, sinceContactSec: 0, fov: 40 })
    expect(start.position.distanceTo(behindHome.position)).toBeCloseTo(0)
    const later = followPose({ home: behindHome, ball, landing, inPlay: true, sinceContactSec: 1, fov: 40 })
    expect(later.target.distanceTo(ball)).toBeLessThan(2)
    expect(later.position.z).toBeGreaterThan(ball.z)
    expect(later.position.y).toBeGreaterThan(ball.y)
  })

  it('原本視角朝本壘時直接切過去，不從球旁邊穿過', () => {
    const pose = followPose({ home: fromOutfield, ball, landing, inPlay: true, sinceContactSec: 0.01, fov: 40 })
    expect(pose.cut).toBe(true)
    expect(pose.fov).toBe(40)
    expect(pose.position.z).toBeGreaterThan(ball.z)
  })

  it('打不遠的球只轉頭看，落點在看台裡時鏡頭留在場內', () => {
    const near = followPose({ home: behindHome, ball: new Vector3(0, 0.1, -3), landing: new Vector3(0, 0, -4), inPlay: true, sinceContactSec: 2, fov: 40 })
    expect(near.position.equals(behindHome.position)).toBe(true)
    const foul = followPose({ home: behindHome, ball: new Vector3(8, 1, 58), landing: new Vector3(8, 0, 59), inPlay: false, sinceContactSec: 3, fov: 40 })
    expect(foul.position.z).toBeLessThan(0)
  })
})
