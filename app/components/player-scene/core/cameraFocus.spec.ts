import { Box3, Ray, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { focusDepth, labelShift, mapNearReach, mapShift, pivotDepth } from './cameraFocus'

const eye = new Vector3(0, 2, 5)
const forward = new Vector3(0, 0, -1)
const player = new Box3(new Vector3(-1, 0, -1), new Vector3(0, 2, 0))
const rayTo = (x: number, y: number, z: number) => new Ray(eye.clone(), new Vector3(x, y, z).sub(eye).normalize())

describe('游標指到的深度', () => {
  it('指到球員時用球員的距離，不是後面地面的距離', () => {
    expect(focusDepth(rayTo(-0.5, 1, 0), forward, [player])).toBeCloseTo(5)
  })

  it('指到地面時用地面的距離', () => {
    expect(focusDepth(rayTo(2, 0, -10), forward, [player])).toBeCloseTo(15)
  })

  it('指到天空時有上限，低頭看時注視點不會落到地面下', () => {
    expect(focusDepth(rayTo(0, 30, -10), forward, [])).toBe(45)
    const down = new Vector3(0, -1, -1).normalize()
    const depth = focusDepth(rayTo(0, 0.1, -40), down, [])
    expect(eye.y + down.y * depth).toBeGreaterThanOrEqual(-1e-6)
  })
})

describe('旋轉支點的深度', () => {
  const far = new Box3(new Vector3(-1, 0, -19), new Vector3(1, 2, -17))

  it('按在球員身上時繞那位球員', () => {
    expect(pivotDepth(rayTo(0.5, 1.5, -18), forward, [player, far], 60)).toBeCloseTo(23)
  })

  it('按在天空或看台時繞前方最近的球員', () => {
    expect(pivotDepth(rayTo(0, 30, -10), forward, [player, far], 60)).toBeCloseTo(5.5)
  })

  it('支點不超過上限，也不會落到地面下', () => {
    expect(pivotDepth(rayTo(0.5, 1.5, -18), forward, [player, far], 10)).toBe(10)
    const down = new Vector3(0, -1, -1).normalize()
    const depth = pivotDepth(rayTo(0, 1, -18), down, [far], 60)!
    expect(eye.y + down.y * depth).toBeGreaterThanOrEqual(-1e-6)
  })

  it('球員都在背後時回傳 null', () => {
    expect(pivotDepth(rayTo(0, 2, 10), new Vector3(0, 0, 1), [player, far], 60)).toBeNull()
  })
})

describe('俯視平移的範圍', () => {
  it('在球場內可以自由移動', () => {
    expect(mapShift(new Vector3(30, 0, -90), 40, 200).length()).toBe(0)
  })

  it('移出球場時拉回邊界', () => {
    const target = new Vector3(300, 0, 100)
    target.add(mapShift(target, 40, 200))
    expect(target.x).toBeCloseTo(68)
    expect(target.z).toBeLessThan(10)
  })

  it('拉到最高時畫面置中在球場', () => {
    const target = new Vector3(40, 0, 0)
    target.add(mapShift(target, 200, 200))
    expect(target.x).toBeCloseTo(0)
    expect(target.z).toBeCloseTo(-48)
  })
})

describe('距離標籤', () => {
  it('靠近左右邊緣時移回畫面內，整塊都看得到', () => {
    expect(-0.98 + labelShift(-0.98, 0.1)).toBeCloseTo(-0.88)
    expect(1.1 + labelShift(1.1, 0.1)).toBeCloseTo(0.88)
  })

  it('本來就在畫面內或離畫面很遠時不移', () => {
    expect(labelShift(0.5, 0.1)).toBe(0)
    expect(labelShift(-2, 0.1)).toBe(0)
  })
})

describe('俯視落點在本壘後方很遠', () => {
  it('起始中心不會被拉回球場裡；拉到最高時仍然置中看全場', () => {
    const reach = mapNearReach(9, 158, 365)
    expect(mapShift(new Vector3(0, 0, 9), 158, 365, reach).z).toBeCloseTo(0)
    expect(9 + mapShift(new Vector3(0, 0, 9), 365, 365, reach).z).toBeCloseTo(-48)
  })
})
