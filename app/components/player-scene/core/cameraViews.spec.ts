import { describe, expect, it } from 'vitest'
import { DEFAULT_FOV, fitFov, mapPreset, showsLandingLabel, VIEW_PRESETS } from './cameraViews'

/** 地面上的點離畫面中心多遠（1 是邊緣），鏡頭近似正上方 */
function onScreen(view: ReturnType<typeof mapPreset>, x: number, z: number, aspect: number) {
  const half = view.position[1] * Math.tan(DEFAULT_FOV * Math.PI / 360)
  return Math.max(Math.abs(x) / (half * aspect), Math.abs(z - view.target[2]) / half)
}

describe('俯視的起始範圍', () => {
  it('落點在內野附近時，維持整個內野的範圍', () => {
    expect(mapPreset({ x: -16, z: -26 }, 1.4)).toEqual({ position: VIEW_PRESETS.top.position, target: VIEW_PRESETS.top.target })
    expect(mapPreset(null, 1.4).position).toEqual(VIEW_PRESETS.top.position)
  })

  it('落點在外野、本壘後方或兩側很遠時，落點與本壘、二壘都在畫面內', () => {
    for (const [x, z] of [[1, -100], [5, 59], [-90, -20]] as const) {
      const view = mapPreset({ x, z }, 1.4)
      expect(onScreen(view, x, z, 1.4)).toBeLessThan(1)
      expect(onScreen(view, 0, 0, 1.4)).toBeLessThan(1)
      expect(onScreen(view, 0, -39, 1.4)).toBeLessThan(1)
    }
  })
})

describe('落點的距離標籤', () => {
  it('落點在場內時顯示，投手近景不顯示', () => {
    expect(showsLandingLabel('catcher', { x: 2, z: -56 })).toBe(true)
    expect(showsLandingLabel('firstBase', { x: 9, z: -5.6 })).toBe(true)
    expect(showsLandingLabel('pitcherClose', { x: 2, z: -56 })).toBe(false)
  })

  it('落點在本壘後方或兩側看台裡時，只有俯視顯示', () => {
    for (const landing of [{ x: 8, z: 59 }, { x: 60, z: -20 }]) {
      expect(showsLandingLabel('pitcher', landing)).toBe(false)
      expect(showsLandingLabel('top', landing)).toBe(true)
    }
  })
})

describe('窄畫布的視野', () => {
  const halfWidth = (fov: number, aspect: number) => Math.tan(fov * Math.PI / 360) * aspect

  it('手機直立時左右看得到的範圍不變少，寬畫布維持原本的視野', () => {
    expect(halfWidth(fitFov(40, 0.85), 0.85)).toBeCloseTo(halfWidth(40, 1.3))
    expect(fitFov(40, 1.6)).toBe(40)
  })
})
