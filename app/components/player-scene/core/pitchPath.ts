/**
 * 投手出手到擊球的球路（純函式，three 座標、公尺、秒）。
 * 投手與打者的資料不是同一球，中間沒有量測，出手點與擊球點是資料的位置。
 * 有量到來球時，到達擊球點的方向與速度照實測（measuredPitch）；沒有時用固定球速模擬（simulatePitch）。
 */
import { Vector3 } from 'three'

/** 模擬直球的平均球速：130 km/h */
export const SIMULATED_PITCH_MPS = 130 / 3.6
/** 後旋讓球少掉一部分下墜（重力 9.81 扣掉約 6）；橫移朝投球手那一側 */
const VERTICAL_ACCELERATION = -9.81 + 6
const HORIZONTAL_ACCELERATION = 3

export interface BallPath {
  durationSec: number
  /** 出發後 t 秒的位置；t 會夾在 0 到 durationSec 之間 */
  at: (t: number, out?: Vector3) => Vector3
  /** 照同樣的速度與加速度飛下去，穿過 z 平面時的位置（可在終點之後）；前後方向沒有加速度 */
  crossZ: (z: number) => Vector3
}

/** 等加速度路徑：durationSec 秒後剛好從 start 到 end */
export function accelerationPath(start: Vector3, end: Vector3, durationSec: number, acceleration: Vector3): BallPath {
  const from = start.clone()
  const velocity = end.clone().sub(start).divideScalar(durationSec).addScaledVector(acceleration, -durationSec / 2)
  const position = (s: number, out: Vector3) => out.copy(from).addScaledVector(velocity, s).addScaledVector(acceleration, s * s / 2)
  return {
    durationSec,
    at: (t, out = new Vector3()) => position(Math.min(Math.max(t, 0), durationSec), out),
    crossZ: z => position((z - from.z) / velocity.z, new Vector3()),
  }
}

/** 從 start 出發，以量到的速度到達 contact；兩頭都固定，中間用等加速度補成平順的弧線 */
export function measuredPitch(start: Vector3, contact: Vector3, velocity: Vector3, durationSec = (contact.z - start.z) / velocity.z): BallPath {
  // 指定飛行時間時，前後方向改成剛好飛完的等速
  const arrive = velocity.clone().setZ((contact.z - start.z) / durationSec)
  const acceleration = start.clone().sub(contact).addScaledVector(arrive, durationSec).multiplyScalar(2 / durationSec ** 2)
  return accelerationPath(start, contact, durationSec, acceleration)
}

export function simulatePitch(release: Vector3, contact: Vector3, throwsLeft: boolean, speedMps = SIMULATED_PITCH_MPS): BallPath {
  // 投手面向本壘（+Z）時左手在 +X
  const acceleration = new Vector3(throwsLeft ? HORIZONTAL_ACCELERATION : -HORIZONTAL_ACCELERATION, VERTICAL_ACCELERATION, 0)
  return accelerationPath(release, contact, release.distanceTo(contact) / speedMps, acceleration)
}
