/** 跟球鏡頭：擊球後鏡頭跟在球後面（純函式，three 座標、公尺、秒） */
import { MathUtils, Vector3 } from 'three'

export interface CameraPose {
  position: Vector3
  target: Vector3
  fov: number
}

/** 跟在球後方多遠、多高 */
const BEHIND_M = 10
const ABOVE_M = 2.5
/** 看向球的上方一點，畫面裡才有看台與天空，不會只剩草地 */
const LOOK_ABOVE_M = 1.5
/** 飛不到這麼遠的球，鏡頭留在原地轉頭看就好 */
const SHORT_HIT_M = 10
/** 從原本視角移到球後面的時間 */
const BLEND_SEC = 0.6
/** 落點在看台裡時改站在投手丘前上方往回看，鏡頭才不會鑽進看台 */
const FOUL_SPOT = new Vector3(0, 4, -12)

export interface FollowInput {
  /** 開始跟球之前的鏡頭 */
  home: CameraPose
  ball: Vector3
  landing: Vector3
  /** 落點在場內（不在看台裡） */
  inPlay: boolean
  sinceContactSec: number
  fov: number
}

/** @returns 鏡頭該在的位置；cut 表示原本視角朝反方向，直接切過去，不從球旁邊穿過 */
export function followPose({ home, ball, landing, inPlay, sinceContactSec, fov }: FollowInput): CameraPose & { cut: boolean } {
  const away = landing.clone().setY(0)
  const goal = home.position.clone()
  if (!inPlay)
    goal.copy(FOUL_SPOT)
  else if (away.length() >= SHORT_HIT_M)
    goal.copy(ball).addScaledVector(away.clone().normalize(), -BEHIND_M).add(new Vector3(0, ABOVE_M, 0))
  const moves = !goal.equals(home.position)
  const facing = home.target.clone().sub(home.position).setY(0)
  const cut = moves && facing.dot(away) < 0
  const t = cut ? 1 : MathUtils.smoothstep(sinceContactSec, 0, BLEND_SEC)
  return {
    position: home.position.clone().lerp(goal, t),
    target: home.target.clone().lerp(ball.clone().setY(ball.y + LOOK_ABOVE_M), t),
    fov: MathUtils.lerp(home.fov, fov, t),
    cut,
  }
}
