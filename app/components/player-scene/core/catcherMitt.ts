/**
 * 捕手手套跟著來球移動（純函式，three 座標、公尺、秒）。捕手沒有量測資料，這段是模擬：
 * 看到球之後開始移動，在「球如果沒被打到、會穿過手套那個深度」的時間與位置停住，停一下再回到準備位置。
 */
import type { BallPath } from './pitchPath'
import { Vector3 } from 'three'

/** 球飛了幾成之後手套才開始動（反應時間） */
const REACT_AT = 0.3
const HOLD_SEC = 0.35
const RETURN_SEC = 0.8
/** 手套最多離準備位置多遠，手臂才伸得到 */
const MAX_REACH_M = 0.35

export interface MittPlan {
  ready: Vector3
  target: Vector3
  startSec: number
  arriveSec: number
}

/** ready、target 都是手腕位置；pocket 是手腕到手套中心的向量 */
export function planMitt(path: BallPath, releaseSec: number, ready: Vector3, pocket: Vector3): MittPlan {
  const end = path.at(path.durationSec)
  const step = 0.01
  const velocity = end.clone().sub(path.at(path.durationSec - step)).divideScalar(step)
  const extra = Math.max((ready.z + pocket.z - end.z) / velocity.z, 0)
  const move = end.addScaledVector(velocity, extra).sub(pocket).sub(ready).clampLength(0, MAX_REACH_M)
  return {
    ready: ready.clone(),
    target: ready.clone().add(move),
    startSec: releaseSec + path.durationSec * REACT_AT,
    arriveSec: releaseSec + path.durationSec + extra,
  }
}

function ease(t: number): number {
  const s = Math.min(Math.max(t, 0), 1)
  return s * s * (3 - 2 * s)
}

export function mittWrist(plan: MittPlan, timeSec: number, out = new Vector3()): Vector3 {
  const go = ease((timeSec - plan.startSec) / (plan.arriveSec - plan.startSec))
  const back = ease((timeSec - plan.arriveSec - HOLD_SEC) / RETURN_SEC)
  return out.lerpVectors(plan.ready, plan.target, go - back)
}
