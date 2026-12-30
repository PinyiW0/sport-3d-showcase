/**
 * 「繞著一根軸往哪邊」的方向（純函式）：手指繞球棒的角度、手肘繞「肩到手」連線的方向都用這裡算。
 * 逐幀只看資料的話，方向和軸接近平行時會失去依據，手或手肘一瞬間就翻過去。
 * 所以先看完整段揮棒：把角度接成連續的，再依「當時方向有多可靠」加權平滑。
 */
import { Quaternion, Vector3 } from 'three'

export interface RollSample {
  /** 軸（單位向量） */
  axis: Vector3
  /** 希望朝向的方向（單位向量），只用到垂直於軸的部分 */
  toward: Vector3
  /** 握棒權重，0 代表手已放開 */
  weight: number
}

/** 可靠度低於這個值的樣本不拿來接續角度 */
const MIN_CONFIDENCE = 0.02

/** @returns 每個樣本時刻該朝的方向（垂直於軸的單位向量） */
export function smoothRoll(samples: readonly RollSample[], sigma: number): Vector3[] {
  if (samples.length === 0)
    return []
  // 參考方向跟著軸走、不繞軸自轉，角度才能前後比較
  const references: Vector3[] = []
  const first = samples[0]!.axis
  let reference = new Vector3(Math.abs(first.y) < 0.9 ? 0 : 1, Math.abs(first.y) < 0.9 ? 1 : 0, 0)
  const turn = new Quaternion()
  samples.forEach(({ axis }, i) => {
    if (i > 0)
      reference = reference.clone().applyQuaternion(turn.setFromUnitVectors(samples[i - 1]!.axis, axis))
    reference = reference.clone().addScaledVector(axis, -reference.dot(axis)).normalize()
    references.push(reference)
  })

  const angles: number[] = []
  const confidence: number[] = []
  let lastKnown = -1
  samples.forEach(({ axis, toward, weight }, i) => {
    const side = toward.clone().addScaledVector(axis, -toward.dot(axis))
    const trust = side.lengthSq() * weight
    confidence.push(Math.max(trust, MIN_CONFIDENCE))
    if (trust <= MIN_CONFIDENCE) {
      angles.push(angles[lastKnown] ?? 0)
      return
    }
    const raw = Math.atan2(side.dot(new Vector3().crossVectors(axis, references[i]!)), side.dot(references[i]!))
    const before = angles[lastKnown]
    const angle = before == null ? raw : before + Math.atan2(Math.sin(raw - before), Math.cos(raw - before))
    angles.push(angle)
    // 不可靠的那幾格：兩頭可靠的角度之間平均轉過去；開頭那段直接用第一個可靠的角度
    for (let k = lastKnown + 1; k < i; k++)
      angles[k] = before == null ? angle : before + (angle - before) * (k - lastKnown) / (i - lastKnown)
    lastKnown = i
  })

  const reach = Math.ceil(sigma * 3)
  return samples.map(({ axis }, i) => {
    let sum = 0
    let total = 0
    for (let j = Math.max(i - reach, 0); j <= Math.min(i + reach, samples.length - 1); j++) {
      const w = confidence[j]! * Math.exp(-((j - i) ** 2) / (2 * sigma * sigma))
      sum += w * angles[j]!
      total += w
    }
    return references[i]!.clone().applyAxisAngle(axis, sum / total)
  })
}
