/**
 * 把既有 bpe-data 解析結果（BpeResult）轉成本模組用的資料：
 * 17 個人體關節序列、球棒兩端點序列、球的位置序列與擊球時間。
 * 解析本身沿用 bpe-data/core/parseBpeResult，這裡不重寫。
 *
 * BPE 座標：cm、z-up、原點本壘板尖端、+x 一壘、+y 投手。
 */
import type { BpePoint3, BpeResult } from '../../bpe-data/core/types'
import type { PoseFrame } from './types'

/** COCO-17 的關節數；BPE 的 19 點前 17 點同序，後面是球棒 */
const BODY_JOINT_COUNT = 17

export interface BpePose {
  /** 17 點人體，timestampMs = time_s × 1000 */
  body: PoseFrame[]
  /** 每幀兩點：[knob（握把端）, head（棒頭端）]；任一端缺測就是 null */
  bat: PoseFrame[]
  /** 與 body 同長；缺測為 null（cm、z-up） */
  ball: Array<BpePoint3 | null>
  /** 擊球時間（毫秒，同 body 的時間軸）；資料沒有擊球點時為 null */
  contactMs: number | null
  /** 資料給的擊球點（cm、z-up）；沒有時為 null */
  contactPoint: BpePoint3 | null
  /** 資料取樣率（Hz）；缺 sample_period_s 時為 null */
  sampleRateHz: number | null
  /** 擊球後的預測飛行；資料沒有落點時為 null */
  flight: HitFlight | null
}

/** 擊球後的預測飛行：落點、距離、滯空時間，都是 BPE 資料給的值 */
export interface HitFlight {
  /** 預測落點（公尺；x 朝一壘、y 朝投手，同 BPE 座標） */
  landingM: { x: number, y: number }
  /** 預測飛行距離（公尺） */
  distanceM: number
  /** 預估滯空時間（秒）；資料沒給時為 null */
  hangTimeS: number | null
}

/** 從 BPE 原始 JSON 讀預測落點與距離；欄位缺漏或不是數字就回傳 null */
export function readHitFlight(raw: unknown): HitFlight | null {
  const payload = (raw as { payload?: Record<string, unknown> } | null)?.payload
  const landing = payload?.predicted_landing_point_m
  if (!Array.isArray(landing) || typeof landing[0] !== 'number' || typeof landing[1] !== 'number')
    return null
  const metrics = payload?.metrics as Record<string, { value?: unknown } | undefined> | undefined
  const distance = metrics?.distance?.value
  const hang = metrics?.estimated_hang_time?.value
  return {
    landingM: { x: landing[0], y: landing[1] },
    distanceM: typeof distance === 'number' ? distance : Math.hypot(landing[0], landing[1]),
    hangTimeS: typeof hang === 'number' && hang > 0 ? hang : null,
  }
}

/** 找球棒兩端點的索引；名稱看不出哪端是棒頭時，照骨頭原本方向把 to 當棒頭（同 batter-pose） */
function findBatEnds(result: BpeResult): { knob: number, head: number } | null {
  const swing = result.swing
  if (!swing)
    return null
  const names = swing.jointNames
  const bone = swing.bones.find(b => b.kind === 'bat')
  if (!bone)
    return null
  const fromIsHead = names[bone.from]!.includes('head') && !names[bone.to]!.includes('head')
  return fromIsHead ? { knob: bone.to, head: bone.from } : { knob: bone.from, head: bone.to }
}

/** 解析結果沒有 3D 揮棒動畫時回傳 null */
export function toBpePose(result: BpeResult): BpePose | null {
  const swing = result.swing
  if (!swing || swing.frames.length === 0)
    return null
  const ends = findBatEnds(result)

  const body: PoseFrame[] = []
  const bat: PoseFrame[] = []
  const ball: Array<BpePoint3 | null> = []
  for (const frame of swing.frames) {
    const timestampMs = frame.timeS * 1000
    body.push({ timestampMs, points: frame.joints.slice(0, BODY_JOINT_COUNT) })
    bat.push({
      timestampMs,
      points: ends ? [frame.joints[ends.knob] ?? null, frame.joints[ends.head] ?? null] : [null, null],
    })
    ball.push(frame.ball)
  }

  const contactMs = result.contact?.timeS != null
    ? result.contact.timeS * 1000
    : swing.contactFrame != null
      ? swing.frames[swing.contactFrame]!.timeS * 1000
      : null

  return {
    body,
    bat,
    ball,
    contactMs,
    contactPoint: result.contact?.pointCm ?? null,
    sampleRateHz: swing.samplePeriodS ? 1 / swing.samplePeriodS : null,
    flight: null,
  }
}
